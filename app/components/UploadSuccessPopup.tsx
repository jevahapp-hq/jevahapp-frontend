import { Ionicons } from "@expo/vector-icons";
import { useSyncExternalStore } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import {
  dismissUploadSuccessNotice,
  getBackgroundUploadSnapshot,
  subscribeBackgroundUpload,
} from "../../src/shared/upload/backgroundUploadIndicator";

/** Shown after the header ring finishes a successful post. */
export default function UploadSuccessPopup() {
  const upload = useSyncExternalStore(
    subscribeBackgroundUpload,
    getBackgroundUploadSnapshot,
    getBackgroundUploadSnapshot
  );

  return (
    <Modal
      visible={upload.success}
      transparent
      animationType="fade"
      onRequestClose={dismissUploadSuccessNotice}
    >
      <Pressable
        onPress={dismissUploadSuccessNotice}
        style={{
          flex: 1,
          backgroundColor: "rgba(16, 24, 40, 0.45)",
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: 28,
        }}
      >
        <Pressable
          onPress={() => {}}
          style={{
            width: "100%",
            maxWidth: 320,
            backgroundColor: "#FFFFFF",
            borderRadius: 16,
            paddingHorizontal: 20,
            paddingTop: 22,
            paddingBottom: 18,
            alignItems: "center",
          }}
        >
          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: 26,
              backgroundColor: "#E7F3F1",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 14,
            }}
          >
            <Ionicons name="checkmark-circle" size={32} color="#256E63" />
          </View>
          <Text
            style={{
              fontFamily: "PlusJakartaSans-Bold",
              fontSize: 17,
              lineHeight: 22,
              color: "#1D2939",
              textAlign: "center",
            }}
          >
            Uploaded successfully
          </Text>
          <Text
            style={{
              marginTop: 8,
              fontFamily: "PlusJakartaSans-Medium",
              fontSize: 14,
              lineHeight: 20,
              color: "#667085",
              textAlign: "center",
            }}
          >
            Waiting for admin approval.
          </Text>
          <Pressable
            onPress={dismissUploadSuccessNotice}
            style={{
              marginTop: 18,
              alignSelf: "stretch",
              height: 44,
              borderRadius: 10,
              backgroundColor: "#12382F",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              style={{
                fontFamily: "PlusJakartaSans-SemiBold",
                fontSize: 15,
                color: "#FFFFFF",
              }}
            >
              OK
            </Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
