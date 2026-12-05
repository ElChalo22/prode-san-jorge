import { Image, StyleSheet, Text, View } from "react-native";

export default function Prode22Logo({ isDark = true }: { isDark?: boolean }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="prode22" style={styles.brand}>
      <Image source={require("../public/prode22-icon.png")} style={styles.icon} />
      <Text style={[styles.name, { color: isDark ? "#FFFFFF" : "#101820" }]}>
        prode<Text style={{ color: isDark ? "#59DF91" : "#147D42" }}>22</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 },
  icon: { width: 48, height: 48, borderRadius: 10, resizeMode: "contain" },
  name: { fontSize: 48, fontWeight: "900", fontStyle: "italic", letterSpacing: -2 },
});
