package app.dar.family

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/**
 * Files another app shares to Dar (lab report PDFs, Apple/Samsung Health
 * exports). They are copied into the app's cache, and the web app reads them
 * through the local server (Capacitor.convertFileSrc) and opens the same
 * import page the web share target uses.
 */
@CapacitorPlugin(name = "DarShare")
class DarSharePlugin : Plugin() {
    private var pending: Intent? = null

    override fun load() {
        pending = activity.intent?.takeIf { isShare(it) }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        if (isShare(intent)) {
            pending = intent
            notifyListeners("shared", JSObject(), true)
        }
    }

    private fun isShare(intent: Intent) =
        intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE

    @Suppress("DEPRECATION")
    private fun uris(intent: Intent): List<Uri> {
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val list: ArrayList<Uri>? = if (Build.VERSION.SDK_INT >= 33)
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
            return list ?: emptyList()
        }
        val one: Uri? = if (Build.VERSION.SDK_INT >= 33)
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else intent.getParcelableExtra(Intent.EXTRA_STREAM)
        return listOfNotNull(one)
    }

    private fun nameOf(uri: Uri, n: Int): String {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0)?.let { return it }
        }
        return uri.lastPathSegment?.substringAfterLast('/') ?: "file-$n"
    }

    /** Hands over what was shared since the last call, once. */
    @PluginMethod
    fun take(call: PluginCall) {
        val intent = pending
        pending = null
        val out = JSArray()
        if (intent != null) {
            val folder = File(context.cacheDir, "shared").apply { deleteRecursively(); mkdirs() }
            uris(intent).forEachIndexed { i, uri ->
                try {
                    val name = nameOf(uri, i + 1).replace(Regex("[\\\\/:*?\"<>|]"), "_")
                    val target = File(folder, "${i + 1}-$name")
                    context.contentResolver.openInputStream(uri)?.use { input ->
                        target.outputStream().use { input.copyTo(it) }
                    }
                    out.put(JSObject().apply {
                        put("path", target.absolutePath)
                        put("name", name)
                        put("type", context.contentResolver.getType(uri) ?: "application/octet-stream")
                    })
                } catch (e: Exception) {
                    // a file that can't be read is left out; the page lets them pick it
                    android.util.Log.w("DarShare", "Could not read a shared file", e)
                }
            }
        }
        call.resolve(JSObject().apply {
            put("files", out)
            put("shared", intent != null)
        })
    }
}
