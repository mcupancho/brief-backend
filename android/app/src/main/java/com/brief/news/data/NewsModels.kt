package com.brief.news.data

import kotlinx.serialization.Serializable

@Serializable
data class NewsResponse(
    val generatedAt: String = "",
    val items: List<NewsItem> = emptyList()
)

@Serializable
data class NewsItem(
    val id: String,
    val title: String,
    val source: String = "",
    val category: String = "",
    val url: String,
    val imageUrl: String? = null,
    val publishedAt: String = "",
    val summary: String = "",
    val score: Double = 0.0
)
