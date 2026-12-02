package expo.modules.smslistener

import android.provider.Telephony
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SmsListenerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SmsListener")

    /** Inbox SMS received after sinceMs, oldest first. Rejects if READ_SMS is not granted. */
    AsyncFunction("readInbox") { sinceMs: Double ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val rows = mutableListOf<Map<String, Any>>()
      val projection = arrayOf(
        Telephony.Sms.ADDRESS,
        Telephony.Sms.BODY,
        Telephony.Sms.DATE,
        Telephony.Sms.DATE_SENT,
      )
      context.contentResolver.query(
        Telephony.Sms.Inbox.CONTENT_URI,
        projection,
        "${Telephony.Sms.DATE} > ?",
        arrayOf(sinceMs.toLong().toString()),
        "${Telephony.Sms.DATE} ASC",
      )?.use { cursor ->
        val address = cursor.getColumnIndexOrThrow(Telephony.Sms.ADDRESS)
        val body = cursor.getColumnIndexOrThrow(Telephony.Sms.BODY)
        val date = cursor.getColumnIndexOrThrow(Telephony.Sms.DATE)
        val dateSent = cursor.getColumnIndexOrThrow(Telephony.Sms.DATE_SENT)
        while (cursor.moveToNext()) {
          val received = cursor.getLong(date)
          val sent = cursor.getLong(dateSent)
          rows.add(
            mapOf(
              "address" to (cursor.getString(address) ?: ""),
              "body" to (cursor.getString(body) ?: ""),
              // Match the live receiver's PDU timestamp; fall back to receipt time.
              "date" to (if (sent > 0) sent else received).toDouble(),
              // Receipt time on this phone: the value the "date > sinceMs" filter uses.
              "receivedAt" to received.toDouble(),
            ),
          )
        }
      }
      rows
    }
  }
}
