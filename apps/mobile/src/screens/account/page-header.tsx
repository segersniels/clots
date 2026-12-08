import { useRouter } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { SheetControl, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useCssVariable } from "@/hooks/use-css-variable";

/** The header of a page inside the preferences sheet: back to the page before, the title, and an optional action. */
export function PageHeader({ title, right }: { title: string; right?: ReactNode }) {
  const router = useRouter();
  const foreground = useCssVariable("--foreground");

  return (
    <SheetHeader
      left={
        <SheetControl
          accessibilityLabel="Back"
          onPress={() => router.back()}
          className="size-11 items-center justify-center"
        >
          <ChevronLeft size={24} color={foreground} />
        </SheetControl>
      }
      right={right}
    >
      <SheetTitle>{title}</SheetTitle>
    </SheetHeader>
  );
}

/** One page inside the preferences sheet: its header over its content, which scrolls when it is longer than the sheet. */
export function PreferencesPage({
  title,
  right,
  children,
}: {
  title: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View className="flex-1">
      <PageHeader title={title} right={right} />
      <ScrollView>{children}</ScrollView>
    </View>
  );
}
