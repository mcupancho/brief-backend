package com.brief.news.data

import android.content.Context
import androidx.glance.appwidget.updateAll
import com.brief.news.widget.BriefWidget
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.Json
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

object NewsRepository {
    private const val PREFS = "brief_cache"
    private const val KEY_RESPONSE = "latest_response"
    private val json = Json { ignoreUnknownKeys = true }

    fun cached(context: Context): NewsResponse {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_RESPONSE, null) ?: return NewsResponse()
        return runCatching { json.decodeFromString<NewsResponse>(raw) }.getOrDefault(NewsResponse())
    }

    suspend fun refresh(context: Context): Result<NewsResponse> = withContext(Dispatchers.IO) {
        runCatching {
            val response = BriefApi.create().getBrief()
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_RESPONSE, json.encodeToString(response))
                .putString("last_success", response.generatedAt)
                .apply()
            BriefWidget().updateAll(context)
            response
        }
    }
}
