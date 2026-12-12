package com.brief.news.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.glance.*
import androidx.glance.appwidget.*
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.layout.*
import androidx.glance.text.*
import androidx.glance.material3.GlanceTheme
import com.brief.news.MainActivity
import com.brief.news.data.NewsItem
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.Json

class BriefWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val raw = context.getSharedPreferences("brief_cache", Context.MODE_PRIVATE)
            .getString("latest_response", null)
        provideContent {
            Content(raw)
        }
    }

    @Composable
    private fun Content(raw: String?) {
        val stories = remember(raw) {
            runCatching {
                Json { ignoreUnknownKeys = true }
                    .decodeFromString<com.brief.news.data.NewsResponse>(raw ?: "{}").items
            }.getOrDefault(emptyList())
        }
        val size = LocalSize.current
        val compact = size.width.value < 220 || size.height.value < 150
        val count = when {
            compact -> 2
            size.height.value > 250 -> 6
            else -> 4
        }

        Column(
            modifier = GlanceModifier.fillMaxSize()
                .background(GlanceTheme.colors.surface)
                .cornerRadius(20.dp)
                .padding(14.dp)
                .clickable(actionStartActivity<MainActivity>()),
            verticalAlignment = Alignment.Top
        ) {
            Text(
                "BRIEF",
                style = TextStyle(
                    color = GlanceTheme.colors.primary,
                    fontWeight = FontWeight.Bold
                )
            )
            Spacer(GlanceModifier.height(8.dp))
            if (stories.isEmpty()) {
                Text("Tus noticias importantes aparecerán acá.")
                Text("Abrí Brief para actualizar.")
            } else {
                stories.take(count).forEachIndexed { index, story ->
                    Text(
                        story.title,
                        maxLines = if (compact) 2 else 3,
                        style = TextStyle(
                            color = GlanceTheme.colors.onSurface,
                            fontWeight = if (index == 0) FontWeight.Bold else FontWeight.Medium
                        )
                    )
                    if (index < minOf(count, stories.size) - 1) {
                        Spacer(GlanceModifier.height(8.dp))
                    }
                }
            }
        }
    }
}

class BriefWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = BriefWidget()
}
