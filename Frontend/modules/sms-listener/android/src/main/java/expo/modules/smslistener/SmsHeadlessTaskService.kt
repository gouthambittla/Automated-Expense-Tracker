package expo.modules.smslistener

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** Runs the JS task 'SmsReceivedTask' with { sender, body, timestamp }, even when the app is closed. */
class SmsHeadlessTaskService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val extras = intent?.extras ?: return null
    return HeadlessJsTaskConfig(TASK_NAME, Arguments.fromBundle(extras), TIMEOUT_MS, true)
  }

  private companion object {
    const val TASK_NAME = "SmsReceivedTask"
    const val TIMEOUT_MS = 20_000L
  }
}
