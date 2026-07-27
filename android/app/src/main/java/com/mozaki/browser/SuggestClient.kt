package com.mozaki.browser

import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

object SuggestClient {
    private val executor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    fun fetch(query: String, callback: (List<String>) -> Unit) {
        executor.execute {
            val result = try {
                val encoded = URLEncoder.encode(query, "UTF-8")
                val url = URL("https://suggestqueries.google.com/complete/search?client=firefox&q=$encoded")
                val connection = url.openConnection() as HttpURLConnection
                connection.connectTimeout = 4000
                connection.readTimeout = 4000
                connection.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36")
                val body = connection.inputStream.bufferedReader().use { it.readText() }
                connection.disconnect()
                val arr = JSONArray(body)
                val suggestions = arr.optJSONArray(1)
                val list = mutableListOf<String>()
                if (suggestions != null) {
                    for (i in 0 until minOf(suggestions.length(), 8)) {
                        list.add(suggestions.getString(i))
                    }
                }
                list
            } catch (e: Exception) {
                emptyList()
            }
            mainHandler.post { callback(result) }
        }
    }
}
