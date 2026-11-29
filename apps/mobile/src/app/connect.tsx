import { Button, Column, Host, Text, TextInput } from "@expo/ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView } from "react-native";

import { connectToServer, server, toServerOrigin } from "@/utils/server";

export default function ConnectRoute() {
  const router = useRouter();
  const savedAddress = server.get()?.origin ?? "";
  const [address, setAddress] = useState(savedAddress);

  const connect = () => {
    if (address.trim() === "") {
      return;
    }

    connectToServer(toServerOrigin(address));

    // The first start opens this screen in place of the bot list, so there is no list below it.
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/");
    }
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      className="bg-background"
      contentContainerClassName="p-4"
    >
      <Host matchContents={{ vertical: true }}>
        <Column spacing={16}>
          <Text>
            Enter the address that `clots up` prints. This phone must be on your Tailscale network.
          </Text>
          <TextInput
            defaultValue={savedAddress}
            onChangeText={setAddress}
            onSubmitEditing={connect}
            placeholder="clots.your-tailnet.ts.net"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            keyboardType="url"
            returnKeyType="go"
          />
          <Button label="Connect" onPress={connect} disabled={address.trim() === ""} />
        </Column>
      </Host>
    </ScrollView>
  );
}
