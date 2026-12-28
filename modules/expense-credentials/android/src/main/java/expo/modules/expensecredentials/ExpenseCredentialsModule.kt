package expo.modules.expensecredentials

import android.content.MutableContextWrapper
import androidx.credentials.CreatePasswordRequest
import androidx.credentials.CredentialManager
import androidx.credentials.exceptions.CreateCredentialException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ExpenseCredentialsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExpenseCredentials")

    AsyncFunction("savePassword") Coroutine { email: String, password: String ->
      val activity = appContext.currentActivity ?: return@Coroutine
      try {
        CredentialManager.create(activity).createCredential(
          MutableContextWrapper(activity),
          CreatePasswordRequest(id = email, password = password)
        )
      } catch (_: CreateCredentialException) {
        // Declining the prompt or lacking a provider never invalidates authentication.
      }
      Unit
    }
  }
}
