import React from "react";
import { Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

const SIZE = 40;
const STROKE = 3;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Ring that fills with the upload percent, number in the middle. */
export function UploadPercentRing({ progress }: { progress: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(progress)));
  const offset = CIRCUMFERENCE * (1 - pct / 100);

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={`Uploading ${pct} percent`}
      style={{
        width: SIZE,
        height: SIZE,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Svg width={SIZE} height={SIZE} style={{ position: "absolute" }}>
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          stroke="#E4E7EC"
          strokeWidth={STROKE}
          fill="none"
        />
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          stroke="#12382F"
          strokeWidth={STROKE}
          fill="none"
          strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          strokeDashoffset={offset}
          strokeLinecap="round"
          rotation={-90}
          origin={`${SIZE / 2}, ${SIZE / 2}`}
        />
      </Svg>
      <Text
        style={{
          fontSize: 8,
          lineHeight: 10,
          color: "#12382F",
          fontFamily: "PlusJakartaSans-Bold",
          includeFontPadding: false,
        }}
      >
        {pct}%
      </Text>
    </View>
  );
}
