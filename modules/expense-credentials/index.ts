import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

interface Credentials {
  savePassword(email: string, password: string): Promise<void>;
}

const credentials = Platform.OS === 'android'
  ? requireOptionalNativeModule<Credentials>('ExpenseCredentials')
  : null;

// Only the OS credential provider can save passwords. Never persist them in app storage.
export async function offerPasswordSave(email: string, password: string) {
  try {
    await credentials?.savePassword(email, password);
  } catch {
    // Credential saving is optional, including on builds without a provider.
  }
}
