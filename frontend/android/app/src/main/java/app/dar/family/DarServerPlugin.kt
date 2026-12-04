package app.dar.family

import android.webkit.CookieManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * The app reaches the family server at home over the LAN address and away
 * through Tailscale. Both are the same server, but cookies are kept per
 * host, so when the app switches address it carries the sign-in cookie
 * over. The cookie is HttpOnly, which the web side cannot read itself.
 */
@CapacitorPlugin(name = "DarServer")
class DarServerPlugin : Plugin() {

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
