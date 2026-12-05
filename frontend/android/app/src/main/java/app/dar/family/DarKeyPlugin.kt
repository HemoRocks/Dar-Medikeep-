package app.dar.family

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/**
 * Fingerprint sign-in that never leaves the app. The phone makes an EC P-256
 * key in its secure hardware that can only sign right after a fingerprint,
 * face or screen-lock check. Dar's server keeps the public half; to sign in
 * the app signs a one-time challenge from the server (app/family/device_keys.py).
 *
 * The private key can't be read or copied, not even by this app.
 */
@CapacitorPlugin(name = "DarKey")
class DarKeyPlugin : Plugin() {

    private val alias = "dar_device_key"

    private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun authenticators() =
        if (Build.VERSION.SDK_INT >= 30) BIOMETRIC_STRONG or DEVICE_CREDENTIAL else BIOMETRIC_STRONG

    @PluginMethod
    fun available(call: PluginCall) {
        val can = BiometricManager.from(context).canAuthenticate(authenticators())
        call.resolve(JSObject().apply {
            put("available", can == BiometricManager.BIOMETRIC_SUCCESS)
            put("enrolled", can != BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED)
            put("hasKey", keyStore().containsAlias(alias))
        })
    }

    @PluginMethod
    fun create(call: PluginCall) {
        try {
            keyStore().deleteEntry(alias)
            val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(true)
                .apply {
                    if (Build.VERSION.SDK_INT >= 30) {
                        setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL)
                    }
                }
                .build()
            val gen = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
            gen.initialize(spec)
            val pair = gen.generateKeyPair()
            call.resolve(JSObject().apply {
                put("publicKey", Base64.encodeToString(pair.public.encoded, Base64.NO_WRAP))
            })
        } catch (e: Exception) {
            call.reject("Could not make the key: ${e.message}", "CREATE_FAILED")
        }
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        try { keyStore().deleteEntry(alias) } catch (_: Exception) {}
        call.resolve()
    }

    @PluginMethod
    fun sign(call: PluginCall) {
        val challenge = call.getString("challenge")
        if (challenge.isNullOrEmpty()) return call.reject("No challenge", "BAD_INPUT")
        val signature: Signature
        try {
            val key = keyStore().getKey(alias, null) as? PrivateKey
                ?: return call.reject("No key on this phone", "NO_KEY")
            signature = Signature.getInstance("SHA256withECDSA").apply { initSign(key) }
        } catch (e: KeyPermanentlyInvalidatedException) {
            keyStore().deleteEntry(alias)
            return call.reject("The fingerprints on this phone changed", "KEY_INVALIDATED")
        } catch (e: Exception) {
            return call.reject("Could not use the key: ${e.message}", "SIGN_FAILED")
        }

        val activity = activity ?: return call.reject("No screen", "SIGN_FAILED")
        activity.runOnUiThread {
            val prompt = BiometricPrompt(
                activity,
                ContextCompat.getMainExecutor(context),
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        try {
                            val s = result.cryptoObject?.signature ?: signature
                            s.update(challenge.toByteArray(Charsets.US_ASCII))
                            call.resolve(JSObject().apply {
                                put("signature", Base64.encodeToString(s.sign(), Base64.NO_WRAP))
                            })
                        } catch (e: Exception) {
                            call.reject("Could not sign: ${e.message}", "SIGN_FAILED")
                        }
                    }

                    override fun onAuthenticationError(code: Int, msg: CharSequence) {
                        val cancelled = code == BiometricPrompt.ERROR_USER_CANCELED ||
                            code == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                            code == BiometricPrompt.ERROR_CANCELED
                        call.reject(msg.toString(), if (cancelled) "CANCELLED" else "SIGN_FAILED")
                    }
                },
            )
            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle(call.getString("title") ?: "Sign in to Dar")
                .setSubtitle(call.getString("subtitle") ?: "")
                .setAllowedAuthenticators(authenticators())
                .apply { if (Build.VERSION.SDK_INT < 30) setNegativeButtonText(call.getString("cancel") ?: "Cancel") }
                .build()
            prompt.authenticate(info, BiometricPrompt.CryptoObject(signature))
        }
    }
}
