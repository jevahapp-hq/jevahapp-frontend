/**
 * AGP 9 rejects getDefaultProguardFile('proguard-android.txt').
 * Point the libraries that still use it at proguard-android-optimize.txt
 * so EAS release builds can evaluate their Gradle projects.
 */
const fs = require("fs");
const path = require("path");

const files = [
  "node_modules/react-native-blob-util/android/build.gradle",
  "node_modules/react-native-date-picker/android/build.gradle",
];

const from = "proguard-android.txt";
const to = "proguard-android-optimize.txt";

for (const rel of files) {
  const file = path.join(__dirname, "..", rel);
  if (!fs.existsSync(file)) continue;
  const source = fs.readFileSync(file, "utf8");
  if (!source.includes(from)) continue;
  fs.writeFileSync(file, source.split(from).join(to));
}

// MMKV 2.2.4 and its annotation AAR both use namespace com.tencent.mmkv.
// AGP 9 rejects that when merging the release manifest. The annotation AAR
// only ships a platform annotation, so it can stay off the app classpath.
const mmkvGradle = path.join(
  __dirname,
  "..",
  "node_modules/react-native-mmkv/android/build.gradle"
);
if (fs.existsSync(mmkvGradle)) {
  const source = fs.readFileSync(mmkvGradle, "utf8");
  const needle = 'implementation "io.github.zhongwuzw:mmkv:2.2.4"';
  if (source.includes(needle) && !source.includes('module: "annotation"')) {
    fs.writeFileSync(
      mmkvGradle,
      source.replace(
        needle,
        `implementation("io.github.zhongwuzw:mmkv:2.2.4") {
    exclude group: "io.github.zhongwuzw", module: "annotation"
  }`
      )
    );
  }
}
