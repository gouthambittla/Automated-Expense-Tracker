package expo.modules.smslistener

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log
import com.facebook.react.HeadlessJsTaskService

/**
 * Receives every incoming SMS and hands it to the JS task 'SmsReceivedTask'. A long
 * SMS arrives as several PDUs: they are joined, per sender, into one message.
 * The SMS text is never logged.
 */
class SmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent)?.filterNotNull() ?: return

    parts.groupBy { it.displayOriginatingAddress ?: it.originatingAddress ?: "" }
      .forEach { (sender, messageParts) ->
        val service = Intent(context, SmsHeadlessTaskService::class.java).apply {
          putExtra("sender", sender)
          putExtra("body", messageParts.joinToString("") { it.displayMessageBody ?: it.messageBody ?: "" })
          // Same value the inbox stores as date_sent, so readInbox gives the same smsRef.
          putExtra("timestamp", messageParts.first().timestampMillis.toDouble())
        }
        try {
          context.startService(service)
          HeadlessJsTaskService.acquireWakeLockNow(context)
        } catch (e: IllegalStateException) {
          // Background start refused; the inbox catch-up on next app open picks it up.
          Log.w(TAG, "Could not start SMS task: ${e.javaClass.simpleName}")
        }
      }
  }

  private companion object {
    const val TAG = "SmsListener"
  }
}
