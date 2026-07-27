package com.mozaki.browser

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class Bookmark(val url: String, val title: String)

class BookmarksStore(context: Context) {
    private val prefs = context.getSharedPreferences("mozaki_bookmarks", Context.MODE_PRIVATE)

    fun list(): List<Bookmark> {
        val raw = prefs.getString("items", "[]") ?: "[]"
        val arr = JSONArray(raw)
        val result = mutableListOf<Bookmark>()
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            result.add(Bookmark(obj.getString("url"), obj.getString("title")))
        }
        return result
    }

    fun contains(url: String): Boolean = list().any { it.url == url }

    fun add(url: String, title: String) {
        if (contains(url)) return
        val items = list().toMutableList()
        items.add(Bookmark(url, title.ifBlank { url }))
        save(items)
    }

    fun remove(url: String) {
        save(list().filterNot { it.url == url })
    }

    private fun save(items: List<Bookmark>) {
        val arr = JSONArray()
        items.forEach {
            val obj = JSONObject()
            obj.put("url", it.url)
            obj.put("title", it.title)
            arr.put(obj)
        }
        prefs.edit().putString("items", arr.toString()).apply()
    }
}
