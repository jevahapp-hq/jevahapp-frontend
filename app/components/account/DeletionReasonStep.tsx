import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Text, TextInput, TouchableOpacity, View } from "react-native";
import {
  DELETION_REASON_LABELS,
  type DeletionReason,
} from "../../utils/accountDeletion";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const REASON_ORDER: DeletionReason[] = [
  "not_using",
  "content_not_relevant",
  "bugs_or_performance",
  "too_many_notifications",
  "privacy_concerns",
  "found_alternative",
  "other",
];

const REASON_ICONS: Record<DeletionReason, IoniconName> = {
  not_using: "time-outline",
  content_not_relevant: "albums-outline",
  bugs_or_performance: "bug-outline",
  too_many_notifications: "notifications-off-outline",
  privacy_concerns: "shield-checkmark-outline",
  found_alternative: "swap-horizontal-outline",
  other: "ellipsis-horizontal-circle-outline",
};

type DeletionReasonStepProps = {
  selectedReason: DeletionReason | null;
  onSelectReason: (reason: DeletionReason) => void;
  details: string;
  onChangeDetails: (details: string) => void;
  editable?: boolean;
};

export default function DeletionReasonStep({
  selectedReason,
  onSelectReason,
  details,
  onChangeDetails,
  editable = true,
}: DeletionReasonStepProps) {
  const requiresDetails = selectedReason === "other";

  return (
    <View className="px-5 pb-8">
      <View className="pt-6 pb-5">
        <View className="self-start rounded-full bg-[#EAF4F1] px-3 py-1 mb-3">
          <Text className="text-[11px] font-rubik-semibold tracking-[1.2px] text-[#0A332D]">
            BEFORE YOU GO
          </Text>
        </View>
        <Text className="text-[27px] leading-[33px] font-rubik-semibold text-[#101828]">
          What's making you leave?
        </Text>
        <Text className="mt-2 text-[15px] leading-6 font-rubik text-[#667085]">
          Your answer helps us understand what to improve. It only takes a
          moment and won't affect deleting your account.
        </Text>
      </View>

      <View accessibilityRole="radiogroup">
        {REASON_ORDER.map((reason) => {
          const selected = selectedReason === reason;
          return (
            <TouchableOpacity
              key={reason}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              activeOpacity={0.75}
              onPress={() => onSelectReason(reason)}
              disabled={!editable}
              className={`flex-row items-center rounded-2xl border px-4 py-4 mb-3 ${
                selected
                  ? "border-[#0A332D] bg-[#F1F7F5]"
                  : "border-[#E7ECEA] bg-white"
              }`}
            >
              <View
                className={`w-11 h-11 rounded-full items-center justify-center mr-3 ${
                  selected ? "bg-[#0A332D]" : "bg-[#F2F4F7]"
                }`}
              >
                <Ionicons
                  name={REASON_ICONS[reason]}
                  size={20}
                  color={selected ? "#FFFFFF" : "#475467"}
                />
              </View>
              <Text
                className={`flex-1 text-[15px] leading-5 ${
                  selected
                    ? "font-rubik-semibold text-[#0A332D]"
                    : "font-rubik-medium text-[#1D2939]"
                }`}
              >
                {DELETION_REASON_LABELS[reason]}
              </Text>
              <View
                className={`w-[22px] h-[22px] rounded-full border items-center justify-center ml-3 ${
                  selected
                    ? "border-[#0A332D] bg-[#0A332D]"
                    : "border-[#D0D5DD] bg-white"
                }`}
              >
                {selected ? (
                  <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                ) : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      <View className="mt-4">
        <View className="flex-row items-center justify-between mb-2">
          <Text className="text-sm font-rubik-semibold text-[#344054]">
            Anything else we should know?
          </Text>
          <Text className="text-xs font-rubik text-[#98A2B3]">
            {details.length}/300
          </Text>
        </View>
        <View
          className={`rounded-2xl border bg-white px-4 py-3 ${
            requiresDetails && !details.trim()
              ? "border-[#F04438]"
              : "border-[#E7ECEA]"
          }`}
        >
          <TextInput
            value={details}
            onChangeText={onChangeDetails}
            editable={editable}
            multiline
            maxLength={300}
            textAlignVertical="top"
            placeholder={
              requiresDetails
                ? "Tell us a little about what led you to leave..."
                : "Share anything else that could help us improve (optional)"
            }
            placeholderTextColor="#98A2B3"
            className="min-h-[96px] text-[15px] leading-6 font-rubik text-[#101828]"
            style={{ color: "#101828", fontSize: 15 }}
          />
        </View>
        {requiresDetails && !details.trim() ? (
          <Text className="mt-2 text-xs font-rubik text-[#B42318]">
            Please add a short note so we understand your reason.
          </Text>
        ) : null}
      </View>

      <View className="flex-row items-center mt-5 px-1">
        <Ionicons name="lock-closed-outline" size={14} color="#98A2B3" />
        <Text className="ml-2 flex-1 text-xs leading-4 font-rubik text-[#98A2B3]">
          Your feedback is private and used only to improve Jevah.
        </Text>
      </View>
    </View>
  );
}
