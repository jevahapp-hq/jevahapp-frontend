# Backend Handoff — Media Likes & Delete Account

**Date:** December 2026
**From:** Frontend (Jevah mobile app)
**Purpose:** Confirm frontend alignment with the production contracts and resolve open questions for likes, realtime corroboration, and account deletion.

---

## 1. Media like system — implemented frontend behavior

The client now follows the **Media Like System — Frontend Corroboration Guide** (December 2026):

- **Single source of truth:** one shared Zustand store (`useInteractionStore`) keyed by `contentId`; cards, reels, library, and feed read `likes` and `userInteractions.liked` from it.
- **Write path:** `PUT /api/content/:contentType/:contentId/like` to like and `DELETE /api/content/:contentType/:contentId/like` to unlike. `POST` toggle is kept only as a compatibility wrapper. Content types map to `media`, `merch`, or `artist` as documented (`videos`, `music`, `audio`, `ebook`, `podcast`, `sermon`, `live`, `recording` → `media`).
- **Authoritative response:** client requires `200` + `{ success: true, data: { contentId, liked, likeCount } }` (or `liked`/`totalLikes` via legacy parsing) and replaces optimistic state with the returned `liked` and `likeCount`.
- **Optimistic + rollback:** tap paints immediately; in-flight double-taps for the same `contentId` are ignored; failures (`400`, `401`, `404`, `429`, `500`, network) roll back to the previous corroborated snapshot. No silent zero fallback.
- **Feed seeding:** media list payloads are seeded from `likeCount`/`totalLikes` and `hasLiked`/`liked`/`userInteractions.liked`; existing optimistic/server/socket state is never overwritten by feed data.
- **Corroboration:**
  - `POST /api/content/batch-metadata` with `{ contentType, contentIds }`, chunked to **max 100 IDs** per request; client expects **`data` to be an object map keyed by `contentId`** (legacy array still parsed).
  - `GET /api/content/:contentType/:contentId/metadata` for single-item detail/player; non-OK responses are treated as failures and preserve cached state.
  - The per-card single-metadata hydration loop was removed; missing viewer state is batched (50 ms debounce) and only requests IDs that did not arrive with feed data.
- **Sockets are corroboration only:** client no longer emits a like write over sockets; `SocketManager.sendLike()` is a no-op. It listens for `like-updated` and `content-like-update` on the existing socket connection and applies updates from the payload.
  - Counts (`likeCount` / `totalLikes`) are applied globally (clamped ≥ 0).
  - `liked` / `userLiked` is applied **only when the event's `userId` matches the current signed-in user**; other users' `liked` flags are ignored.
  - Legacy `content-reaction` is still handled for backward compatibility.
- **Copyright-free songs:** separate write endpoint and separate socket event as documented; like counts are clamped and optimistic failures roll back.

### Files changed (frontend)

- `app/utils/contentInteractionAPI.ts` — PUT/DELETE like writes, strict error handling, metadata parsing (single + batch map, 100-ID chunks).
- `app/store/useInteractionStore.tsx` — optimistic like with exact rollback, in-flight guard, feed seeding, server-authoritative merges, socket merge with self-user check.
- `app/services/SocketManager.ts` — `like-updated` / `content-like-update` listeners, static `disconnectAll()`, socket write path disabled.
- `src/shared/hooks/useHydrateContentStats.ts` — batched missing-stats hydration (no per-card metadata N+1).
- `src/features/media/AllContentTikTok.tsx`, `src/features/media/components/{VideoCard,MusicCard,EbookCard}.tsx`, `app/components/ContentCard.tsx`, `app/components/CopyrightFreeSongModal.tsx`, `src/shared/components/LikeButton.tsx`, `app/utils/contentInteractionAPI.ts` — feed seeding, server truth rendering, socket self-check, clamped counts.
- `src/shared/types/index.ts`, `src/shared/utils/contentHelpers.ts` — preserve `hasLiked`, `liked`, `userInteractions` on transformed media items.

---

## 2. Like system — questions / confirmation needed from backend

1. **Batch metadata contract**
   - Confirm `POST /api/content/batch-metadata` always returns `data` as a **map keyed by `contentId`** (not an array), and that the maximum is strictly 100 IDs per request.
   - For IDs that no longer exist, should rows be omitted or returned as null? Client skips missing rows.
   - On partial failure, does the endpoint return the rows it could resolve or fail the whole chunk?

2. **Single metadata contract**
   - Confirm `GET /api/content/media/:contentId/metadata` returns `data.likes`, `data.saves`, `data.shares`, `data.views`, `data.comments`, and `data.userInteractions.{liked,saved,shared,viewed}`.
   - Confirm a missing/deleted content item returns `404` (client preserves existing state on non-OK).

3. **Feed list/detail viewer state**
   - Confirm authenticated responses stamp `likeCount` (fallback `totalLikes`) and `hasLiked` (aliases `liked`, `userInteractions.liked`) on **all** media endpoints used by the app, including public routes when `Authorization` is sent:
     - `/api/media`, `/api/media/all-content`, `/api/media/search`, `/api/media/:id`
     - `/api/media/public`, `/api/media/public/all-content`, `/api/media/public/search`, `/api/media/public/:id`
     - default/onboarding content lists, saved/library media, profile media lists
   - If any endpoint omits `hasLiked` for authenticated users, the client falls back to batch metadata; please flag any endpoint that currently cannot populate it.

4. **Write response contract**
   - Confirm `PUT`/`DELETE` like returns `{ success: true, data: { contentId, liked, likeCount } }` for `media`, `merch`, and `artist`.
   - Confirm `POST /api/content/media/:id/like` remains available for existing clients but `PUT`/`DELETE` are the supported idempotent path.
   - Confirm unlike never returns a negative `likeCount`.

5. **Socket room + payload contract (important mismatch to verify)**
   - The frontend currently joins rooms with:
     ```json
     { "event": "join-content", "payload": { "contentId": "...", "contentType": "media" } }
     ```
     and logs the room as `content:media:<contentId>`.
     **Please confirm the actual room naming/join event expected by the backend** (e.g. whether `join-content` joins `content:media:<id>`, or whether the backend expects a different event such as `join-content-room` / room name format). We did not guess a new event name.
   - Confirm `like-updated` and `content-like-update` payload includes **actor user id** and actor-specific liked flag:
     ```json
     {
       "contentId": "694cbaa719660a778e14b9aa",
       "contentType": "media",
       "likeCount": 43,
       "liked": true,
       "userLiked": true,
       "userId": "the-user-who-tapped",
       "timestamp": "2026-12-29T10:00:00.000Z"
     }
     ```
     The client needs `userId` (actor) to decide whether to update the current user's heart. Counts are always global; `liked`/`userLiked` are applied only when `userId` matches the signed-in user.
   - Confirm events are emitted **after** the DB commit for `PUT`, `DELETE`, and `POST`, and that the event's `likeCount` is the committed denormalized count.
   - Confirm socket events are corroboration only and do not require client ACKs; client no longer emits `content-reaction` for likes.
   - Legacy event `content-reaction` is still accepted by the client; confirm whether backend still emits it and whether it will be retired.

6. **Copyright-free songs**
   - Confirm `POST /api/audio/copyright-free/:songId/like` remains the write endpoint (separate collection) and returns `{ success: true, data: { liked, likeCount, viewCount, listenCount } }`.
   - Confirm `copyright-free-song-interaction-updated` includes `userId` of the acting user (and ideally `userLiked`). The client currently falls back to applying `liked` only when `userLiked` is a boolean and no `userId` is present; adding `userId` makes this unambiguous.
   - Confirm `songId` is always included in the event payload (client filters on `data.songId === currentSongId`).

7. **Comment likes**
   - Confirm comment like responses use `likesCount` (as documented) and that comment list payloads return `isLiked` per current user.

8. **Error / rate limit behavior**
   - Confirm `429` is returned when the 120 likes/minute limit is hit and includes a useful `message`.
   - Confirm `401` means invalid/expired token (client rolls back the optimistic heart and leaves retry to the user).

---

## 3. Delete Account — implemented frontend behavior

The client now implements the **Delete Account — Frontend Integration Guide** (December 2026):

- **Endpoint:** `DELETE {API_BASE}/api/users/me` (production: `DELETE https://api.jevahapp.com/api/users/me`).
  - `Authorization: Bearer <accessToken>`
  - `Content-Type: application/json`
  - `credentials: "include"`
  - Body: `{ "confirmation": "DELETE", ...(password ? { password } : {}) }`
  - Never calls `DELETE /api/users/:userId`; never sends a `userId` in path or body.
- **UI flow:** Settings/Account → **Delete account** button below Logout → dedicated two-step screen:
  - **Step 1 — “Why are you leaving?”** premium single-select reason cards, optional details field (max 300 chars, required when “Something else” is selected), and a disabled **Continue** button until a valid reason is chosen.
  - **Step 2 — confirmation:** irreversibility warning, selected reason summary with **Change** link back to step 1, typed `DELETE` confirmation (case/whitespace tolerant), current password for email/password accounts (hidden for known Clerk accounts, shown by default when provider is unknown), and final native confirm dialog: “This cannot be undone.”
  - blocking spinner + disabled inputs/back navigation while submitting; in-flight ref guard prevents double delete;
  - password state cleared after every request finishes; password is never logged.
- **Reason feedback endpoint (new):** immediately before deleting, the app calls `POST /api/users/me/deletion-feedback` with the selected reason and optional details. The request is best-effort with an 8-second timeout so a missing/failed feedback endpoint never blocks account deletion. See section 4 for the contract the backend needs to implement.
- **Provider tracking:** login provider is stored locally (`loginProvider`: `"email"` on email login, `"clerk"` on Clerk/social login). This works around `GET /api/users/me` currently not returning `provider`.
- **Status handling:**
  - `400` → stay on form, show server message; if message mentions password, reveal password field; invalid password stays signed in.
  - `401` / `404` → clear local session and route to `/auth/login`.
  - `403` → show blocked/support message, keep signed in, disable retry until support resolves.
  - `429` → show wait message, stop retrying (disable button).
  - `500` → keep signed in, allow one retry; second `500` shows support message and disables retry. Local data is not wiped.
  - **Timeout / network uncertainty** → call `GET /api/users/me` with the same token:
    - `200` → account still exists, stay signed in, allow retry;
    - `401` / `404` → account gone/token dead, clear local state and route to login;
    - otherwise → keep signed in, ask user to check connection and retry.
- **Local cleanup after `200` / confirmed gone:**
  - disconnect all `SocketManager` sockets; cancel and clear React Query cache;
  - stop global audio/video/media playback and clear playback stores;
  - clear interaction cache, downloads metadata, library, uploads/feed caches, playlists, content cache, reels;
  - clear AsyncStorage auth/user/profile/onboarding/search/notification/comment caches, user-scoped keys (`userFavorites_*`, `userLikes_*`, `userSaves_*`), SecureStore `jwt`, token managers;
  - sign out from Clerk best-effort and `router.replace("/auth/login")`.

### Files added/changed

- `app/utils/accountDeletion.ts` — `deleteMyAccount`, `submitAccountDeletionReason`, `verifySessionAfterTimeout`, `clearLocalAccountData`, deletion reason types/labels, typed `AccountDeletionError`.
- `app/screens/DeleteAccountScreen.tsx` — complete two-step reason + confirmation flow and status handling.
- `app/components/account/DeletionReasonStep.tsx` — premium reason selection step UI.
- `app/components/account/ProfileSummary.tsx`, `app/screens/AccountScreen.tsx` — “Delete account” entry point.
- `app/utils/authUtils.ts`, `app/services/authService.ts`, `app/hooks/useFastLogin.ts` — login provider tracking (email / clerk).
- `app/utils/persistentStorage.ts`, `app/store/useLibraryStore.tsx` — expanded local cleanup coverage.

---

## 4. Delete account — deletion reason feedback endpoint (NEW — backend to implement)

The app collects **why** the user is deleting their account before final confirmation and sends it immediately before `DELETE /api/users/me`.

### Request

```http
POST https://api.jevahapp.com/api/users/me/deletion-feedback
Authorization: Bearer <accessToken>
Content-Type: application/json

{
  "reason": "privacy_concerns",
  "details": "Optional free text, max 500 characters"
}
```

| Field | Required | Rules |
|---|---|---|
| `reason` | Yes | One of the enum values below |
| `details` | No (required by UI when `reason = "other"`) | Trimmed string, max 500 characters; omitted when empty |

### `reason` enum

| Value | UI label |
|---|---|
| `not_using` | I don't use Jevah anymore |
| `content_not_relevant` | The content isn't relevant to me |
| `bugs_or_performance` | The app isn't working properly |
| `too_many_notifications` | Too many notifications or emails |
| `privacy_concerns` | Privacy or data concerns |
| `found_alternative` | I found a better alternative |
| `other` | Something else |

### Suggested response

```json
{
  "success": true,
  "message": "Feedback received"
}
```

HTTP `200` or `201` is accepted by the client.

### Behavior / requirements

- The client sends the same bearer token as the delete request; **no `userId` in path/body and no password in this request**.
- The client calls this endpoint **before** `DELETE /api/users/me` with an 8-second timeout. Any network error, timeout, or non-2xx response is ignored so account deletion is never blocked.
- Because `DELETE /api/users/me` removes the user document, the backend should store this feedback in a **separate collection/audit record** (capturing `userId` and/or email from the token, or snapshotting the user id before deletion) so the feedback survives deletion.
- The client avoids duplicate submissions when the same reason + details are retried after a failed delete attempt; backend may still upsert or keep the latest record per user.
- Confirm the path `/api/users/me/deletion-feedback` and payload field names `reason` / `details`; if backend prefers different names or wants `reasonLabel`, tell us and we will align.
- Confirm max details length (currently 300 in UI, 500 accepted by client helper) and whether feedback should return success even when the delete request itself would be rate-limited/banned.

---

## 5. Delete Account — questions / confirmation needed from backend

1. **Provider field**
   - `GET /api/users/me` currently omits `provider`. Frontend stores the login method locally. **Please add `provider: "email" | "clerk"` to `GET /api/users/me`** (or confirm the field name you prefer) so password requirement can be server-driven.
   - Confirm a Clerk account still succeeds if the client sends a `password` field (guide says the password check runs only for `provider === "email"`). The client sends `password` whenever it is unsure of the provider.

2. **Endpoint + status semantics verification**
   - Confirm production endpoint is exactly `DELETE https://api.jevahapp.com/api/users/me` with `confirmation` and optional `password` in the JSON body.
   - Confirm `200` response is `{ success: true, message: "User account deleted successfully" }`.
   - Confirm the status/message mapping used by the client:
     - `400` `Password is required to delete this account` / `Invalid password` / confirmation message
     - `401` token missing/invalidated/expired, `User not found`
     - `403` `Account is banned`
     - `404` `User not found`
     - `429` `Too many attempts, please try again in an hour`
     - `500` server error (one retry allowed)
   - Confirm token is blacklisted immediately after `200` and `GET /api/users/me` with the old token returns `401` or `404` (used for timeout verification).
   - Confirm rate limit **5 attempts per IP per hour** in production and identify the support contact/channel to show for `403` / repeated `500` (frontend currently shows a generic “contact support” message; no support email exists in the app codebase).

3. **Timeout verification**
   - The client aborts the DELETE after 30 seconds and verifies with `GET /api/users/me` (20-second timeout). Confirm that is acceptable and that the delete operation is safe to verify this way if the original request is still completing server-side.

4. **Session cleanup**
   - Confirm the server clears refresh cookie and refresh tokens on success; the mobile app does not currently store a refresh token outside cookies, but cleanup removes any token/secure-store entries it finds.

---

## 6. Google Play Console — account deletion information

For the Play Console **Data deletion** form, the production backend endpoint is:

```http
DELETE https://api.jevahapp.com/api/users/me
```

Required headers/body:

```http
Authorization: Bearer <accessToken>
Content-Type: application/json

{
  "confirmation": "DELETE",
  "password": "<current password for email/password accounts>"
}
```

Notes for Play Console reviewers:
- The user must be signed in; the endpoint deletes **only the currently authenticated user**.
- Email/password accounts must send their current password; Clerk/social accounts send `confirmation` only.
- The old access token is invalid after success; deletion is immediate and irreversible.
- Production rate limit: 5 attempts per IP per hour.
- The consumer app must **not** use the admin route `DELETE /api/users/:userId`.

**Important:** Google Play Console’s “Account deletion” requirement usually asks for a **publicly accessible web page URL** where users can request deletion (or a web URL explaining the in-app steps and deletion info), not just a raw API endpoint. The API endpoint above is what the app calls; you may also need to host a deletion-request page that describes the in-app path (Jevah app → Account → Delete account) and the data deleted. If a web deletion form is required, backend will need a public deletion-request route or page URL to submit to Play Console.

---

## 7. QA checklist (backend + frontend)

### Likes
- [ ] `PUT` like / `DELETE` unlike are idempotent; duplicate requests do not change count twice.
- [ ] Response body includes `data.liked` and `data.likeCount` for all media/merch/artist writes.
- [ ] `batch-metadata` returns a map keyed by `contentId`; 101 IDs are chunked by frontend into 100 + 1.
- [ ] Authenticated public media reads include `hasLiked: true/false` for the current user.
- [ ] `like-updated` / `content-like-update` include the actor `userId` and correct global `likeCount`.
- [ ] Socket room join event/room name matches backend so live updates are received.
- [ ] Copyright-free unlike/like emits `copyright-free-song-interaction-updated` with `songId`, `likeCount`, and actor identity.

### Delete account
- [ ] Step 1 blocks **Continue** until a reason is selected; selecting “Something else” requires a short note.
- [ ] Step 2 shows the chosen reason; **Change** returns to step 1 with the selection and details preserved.
- [ ] On final confirm, `POST /api/users/me/deletion-feedback` fires before `DELETE /api/users/me`; feedback survives account deletion in a separate store.
- [ ] If the feedback endpoint returns 404/500/timeout, account deletion still proceeds (feedback failure never blocks deletion).
- [ ] Feedback request contains `reason` and optional `details` only — never password or userId in URL/body.
- [ ] Signed-out `DELETE /api/users/me` → `401`.
- [ ] No `confirmation` → `400`; `delete` (case-insensitive) succeeds.
- [ ] Email account without password → `400`; wrong password → `400` and stays signed in; correct password → `200`.
- [ ] Clerk account with `confirmation: "DELETE"` only → `200`; Clerk with unused `password` field also succeeds.
- [ ] Banned account → `403`; sixth attempt in an hour → `429`.
- [ ] After `200`, old token fails `GET /api/users/me`; refresh cookie no longer works; uploads disappear from feeds; counts on other users' media decrement.
- [ ] Timeout followed by `GET /api/users/me` returns `200` when deletion did not complete, `401`/`404` when it did.
- [ ] App clears tokens, caches, sockets, playback, and lands on `/auth/login`; no deleted-user profile/uploads/messages remain visible locally.
