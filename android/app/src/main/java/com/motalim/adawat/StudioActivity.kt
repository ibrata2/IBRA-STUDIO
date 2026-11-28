package com.motalim.adawat

import android.Manifest
import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.io.OutputStream
import java.util.concurrent.ConcurrentHashMap

/** A file the editor is handing over in pieces. */
private class Save(val uri: Uri, val stream: OutputStream, val name: String)

/**
 * IBRA STUDIO's first screen: the video editor. The editor is one web page (assets/index.html, built from /studio) shown in a
 * WebView under a private https address, so it gets secure-context features (video encoding) and keeps its projects in the
 * web view's own storage. The page talks back through [Bridge]: opening the IBMC tools and saving exported files.
 */
class StudioActivity : ComponentActivity() {
    private lateinit var web: WebView
    private var chooser: ValueCallback<Array<Uri>>? = null
    private var pendingMic: PermissionRequest? = null

    private val pickFiles = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        chooser?.onReceiveValue(uris.toTypedArray())
        chooser = null
    }
    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        pendingMic?.let { if (granted) it.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else it.deny() }
        pendingMic = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web = WebView(this)
        web.setBackgroundColor(Color.rgb(11, 13, 20))
        setContentView(web, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        // Keep the page clear of the status and navigation bars and above the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(web) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            setSupportMultipleWindows(false)
            setSupportZoom(false)
        }
        web.addJavascriptInterface(Bridge(), "IbraAndroid")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                if (url.host != HOST) return null
                return try {
                    val name = url.path?.trimStart('/').orEmpty().ifEmpty { "index.html" }
                    val type = if (name.endsWith(".html")) "text/html" else if (name.endsWith(".js")) "text/javascript" else "application/octet-stream"
                    WebResourceResponse(type, "utf-8", assets.open(name))
                } catch (e: Exception) {
                    WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())
                }
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == HOST) return false
                // Links from the About box open in the browser, never inside the editor.
                if (url.scheme == "https" || url.scheme == "http") runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                chooser?.onReceiveValue(null)
                chooser = callback
                val types = params.acceptTypes.filter { it.contains('/') }.ifEmpty { listOf("video/*", "audio/*", "image/*") }
                return try {
                    pickFiles.launch(types.toTypedArray())
                    true
                } catch (e: Exception) {
                    chooser = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE !in request.resources) return request.deny()
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    pendingMic = request
                    askMic.launch(Manifest.permission.RECORD_AUDIO)
                }
            }
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // Inside a project, Back returns to the project list; on the list it leaves the app.
                web.evaluateJavascript("(function(){try{if(window.IBRA&&IBRA.S.project){IBRA.home();return 1}}catch(e){}return 0})()") { result ->
                    if (result != "1") finish()
                }
            }
        })
        if (savedInstanceState == null) web.loadUrl("https://$HOST/index.html") else web.restoreState(savedInstanceState)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onDestroy() {
        chooser?.onReceiveValue(null)
        web.destroy()
        super.onDestroy()
    }

    /** Messages from the page. Called on the web view's own thread, so file writing does not block the screen. */
    private inner class Bridge {
        private val saves = ConcurrentHashMap<String, Save>()

        @JavascriptInterface
        fun post(json: String) {
            try {
                val message = JSONObject(json)
                when (message.optString("cmd")) {
                    "tools" -> runOnUiThread { startActivity(Intent(this@StudioActivity, MainActivity::class.java)) }
                    "saveBegin" -> begin(message.getString("id"), message.optString("name", "IBRA STUDIO.mp4"), message.optString("mime", "video/mp4"))
                    "saveChunk" -> saves[message.getString("id")]?.stream?.write(Base64.decode(message.getString("data"), Base64.DEFAULT))
                    "saveEnd" -> end(message.getString("id"))
                }
            } catch (e: Exception) {
                Log.w("IBRA STUDIO", "bridge: $e")
                runOnUiThread { Toast.makeText(this@StudioActivity, e.message ?: "Error", Toast.LENGTH_LONG).show() }
            }
        }

        private fun begin(id: String, name: String, mime: String) {
            val type = mime.substringBefore(';').ifEmpty { "application/octet-stream" }
            val (collection, folder) = when {
                type.startsWith("video/") -> MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_MOVIES
                type.startsWith("image/") -> MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_PICTURES
                type.startsWith("audio/") -> MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_MUSIC
                else -> MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_DOWNLOADS
            }
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, type)
                put(MediaStore.MediaColumns.RELATIVE_PATH, "$folder/IBRA STUDIO")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = contentResolver.insert(collection, values) ?: error("Could not create $name")
            val stream = contentResolver.openOutputStream(uri) ?: error("Could not write $name")
            saves[id] = Save(uri, stream, "$folder/IBRA STUDIO/$name")
        }

        private fun end(id: String) {
            val save = saves.remove(id) ?: return
            save.stream.close()
            contentResolver.update(save.uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            runOnUiThread { Toast.makeText(this@StudioActivity, save.name, Toast.LENGTH_LONG).show() }
        }
    }

    private companion object {
        const val HOST = "ibra.studio"
    }
}
