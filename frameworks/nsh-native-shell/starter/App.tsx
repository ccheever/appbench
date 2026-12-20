import { mount, Text, View } from "nsh";

function App() {
  return (
    <View testID="app-root" class="flex-1 items-center justify-center bg-background">
      <Text class="text-foreground">AppBench NSH Starter</Text>
    </View>
  );
}

mount(App);
