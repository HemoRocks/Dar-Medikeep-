package app.dar.family

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.CookieManager
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * The app reaches the family server at home over the LAN address and away
 * through Tailscale. Both are the same server, but cookies are kept per
 * host, so when the app switches address it carries the sign-in cookie
 * over. The cookie is HttpOnly, which the web side cannot read itself.
 *
 * From Android 17 an app needs the "local network" permission (part of
 * Nearby devices) to reach anything on the home network, the NAS included.
 */
@CapacitorPlugin(
    name = "DarServer",
    permissions = [Permission(alias = "localNetwork", strings = ["android.permission.ACCESS_LOCAL_NETWORK"])],
)
class DarServerPlugin : Plugin() {

    private fun needsLocalPermission() = Build.VERSION.SDK_INT >= 37

    private fun localState(): String =
        if (!needsLocalPermission()) "granted"
        else when (getPermissionState("localNetwork")) {
            PermissionState.GRANTED -> "granted"
            PermissionState.DENIED -> "denied"
            else -> "prompt"
        }

    private fun resolveLocal(call: PluginCall) {
        val result = JSObject()
        result.put("state", localState())
        call.resolve(result)
    }

    @PluginMethod
    fun localNetwork(call: PluginCall) = resolveLocal(call)

    @PluginMethod
    fun allowLocalNetwork(call: PluginCall) {
        if (localState() == "granted") resolveLocal(call)
        else requestPermissionForAlias("localNetwork", call, "localNetworkDone")
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        call.resolve()
    }

    @PermissionCallback
    private fun localNetworkDone(call: PluginCall) = resolveLocal(call)

    /** Sign-out: forget Dar's cookies on every address it uses. */
    @PluginMethod
    fun clearCookies(call: PluginCall) {
        val urls = call.getArray("urls")?.toList<String>() ?: emptyList()
        val manager = CookieManager.getInstance()
        urls.forEach { url ->
            manager.getCookie(url)?.split(";")?.forEach { part ->
                val name = part.substringBefore("=").trim()
                if (name.isNotEmpty()) {
                    manager.setCookie(url, "$name=; Path=/; Max-Age=0")
                }
            }
        }
        manager.flush()
        call.resolve()
    }

    @PluginMethod
    fun copyCookies(call: PluginCall) {
        val from = call.getString("from")
        val to = call.getString("to")
        if (from.isNullOrBlank() || to.isNullOrBlank()) {
            call.reject("Need from and to")
            return
        }
        val manager = CookieManager.getInstance()
        var copied = 0
        manager.getCookie(from)?.split(";")?.forEach { part ->
            val pair = part.trim()
            if (pair.contains("=")) {
                // a month, like "Keep me signed in"; the server renews it anyway
                manager.setCookie(to, "$pair; Path=/; Max-Age=2592000; SameSite=Lax")
                copied++
            }
        }
        manager.flush()
        val result = JSObject()
        result.put("copied", copied)
        call.resolve(result)
    }
}
