package com.brief.news.worker

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.brief.news.data.NewsRepository

class RefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result =
        if (NewsRepository.refresh(applicationContext).isSuccess) Result.success()
        else Result.retry()
}
