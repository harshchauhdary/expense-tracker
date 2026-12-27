import { StatusBar } from 'expo-status-bar';
import { SQLiteProvider } from 'expo-sqlite';
import { Component, type PropsWithChildren, Suspense, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { invitationTokenFromUrl } from './src/domain/invites';
import { Action } from './src/components/Controls';
import { ExpenseProvider } from './src/context/ExpenseContext';
import { AuthProvider } from './src/context/AuthContext';
import { SyncProvider } from './src/context/SyncContext';
import { migrateDatabase } from './src/data/database';
import { MainApp } from './src/MainApp';
import { colors } from './src/theme';

export default function App() {
  // The invitation must survive the transition from guest to signed-in data.
  const [invite, setInvite] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const receive = (url: string | null) => {
      if (!url || !active) return;
      const web = Platform.OS === 'web';
      const token = invitationTokenFromUrl(url, web ? window.location.origin : undefined);
      if (!token) return;
      if (web) window.history.replaceState(null, '', '/');
      setInvite(token);
    };
    void Linking.getInitialURL().then(receive).catch(() => {});
    const subscription = Linking.addEventListener('url', ({ url }) => receive(url));
    return () => { active = false; subscription.remove(); };
  }, []);
  return (
    <SafeAreaProvider>
    <StartupBoundary>
    <Suspense fallback={<LoadingScreen />}>
      <SQLiteProvider databaseName="expense.db" onInit={migrateDatabase} useSuspense>
        <AuthProvider>
          <ExpenseProvider>
            <SyncProvider>
              <MainApp invite={invite} clearInvite={() => setInvite(null)} />
              <StatusBar style="dark" />
            </SyncProvider>
          </ExpenseProvider>
        </AuthProvider>
      </SQLiteProvider>
    </Suspense>
    </StartupBoundary>
    </SafeAreaProvider>
  );
}

class StartupBoundary extends Component<PropsWithChildren> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <View style={styles.container}>
      <Text style={styles.title}>Unable to open Expense</Text>
      <Text>Check your available storage and try again.</Text>
      <Action label="Try again" onPress={() => this.setState({ failed: false })} />
    </View>;
  }
}

function LoadingScreen() {
  return (
    <View style={styles.container}>
      <View style={styles.mark}><Text style={styles.markText}>$</Text></View>
      <Text style={styles.title}>Expense</Text>
      <ActivityIndicator color={colors.primary} style={styles.spinner} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mark: { alignItems: 'center', backgroundColor: colors.primaryDark, borderRadius: 24, height: 48, justifyContent: 'center', width: 48 },
  markText: { color: colors.accent, fontSize: 21, fontWeight: '800' },
  title: { color: colors.ink, fontSize: 20, fontWeight: '800', marginTop: 12 },
  spinner: { marginTop: 18 },
});
