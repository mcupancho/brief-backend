package com.brief.news

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import com.brief.news.data.NewsItem
import com.brief.news.data.NewsRepository
import com.brief.news.worker.RefreshScheduler
import kotlinx.coroutines.launch
import android.content.Intent
import android.net.Uri

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        RefreshScheduler.schedule(this)
        lifecycleScope.launch { NewsRepository.refresh(this@MainActivity) }

        setContent {
            var stories by remember { mutableStateOf(NewsRepository.cached(this).items) }
            var status by remember { mutableStateOf("Noticias guardadas en el dispositivo") }
            var loading by remember { mutableStateOf(false) }

            MaterialTheme {
                Scaffold { padding ->
                    Column(
                        Modifier.fillMaxSize().padding(padding).padding(horizontal = 18.dp)
                    ) {
                        Spacer(Modifier.height(18.dp))
                        Text("BRIEF", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                        Text("Lo importante, sin ruido.", style = MaterialTheme.typography.headlineMedium)
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Button(
                                enabled = !loading,
                                onClick = {
                                    loading = true
                                    lifecycleScope.launch {
                                        val result = NewsRepository.refresh(this@MainActivity)
                                        stories = NewsRepository.cached(this@MainActivity).items
                                        status = if (result.isSuccess) "Actualizado" else "No se pudo actualizar. Mostrando noticias guardadas."
                                        loading = false
                                    }
                                }
                            ) { Text(if (loading) "Actualizando…" else "Actualizar") }
                        }
                        Text(status, style = MaterialTheme.typography.bodySmall)
                        Spacer(Modifier.height(12.dp))
                        if (stories.isEmpty()) {
                            Text("Todavía no hay noticias. Revisá la URL del backend y volvé a actualizar.")
                        } else {
                            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                items(stories) { story ->
                                    NewsCard(story) {
                                        runCatching {
                                            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(story.url)))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun NewsCard(item: NewsItem, onClick: () -> Unit) {
    ElevatedCard(Modifier.fillMaxWidth().clickable { onClick() }) {
        Column(Modifier.padding(14.dp)) {
            Text(item.category.uppercase(), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.height(4.dp))
            Text(item.title, style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(5.dp))
            Text(
                listOf(item.source, item.publishedAt.take(10)).filter { it.isNotBlank() }.joinToString(" · "),
                style = MaterialTheme.typography.bodySmall
            )
            if (item.summary.isNotBlank()) {
                Spacer(Modifier.height(6.dp))
                Text(item.summary, style = MaterialTheme.typography.bodyMedium, maxLines = 3)
            }
        }
    }
}
