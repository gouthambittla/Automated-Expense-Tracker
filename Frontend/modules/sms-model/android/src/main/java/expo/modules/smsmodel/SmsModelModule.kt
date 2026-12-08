package expo.modules.smsmodel

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.nio.LongBuffer

private const val MODEL_ASSET = "sms_model/sms_student.onnx"
private const val VERSION_ASSET = "sms_model/version.txt"
private const val MAX_WORDS = 96
private const val MAX_CHARS = 16

private class InvalidModelInputException(message: String) : CodedException("ERR_SMS_MODEL_INPUT", message, null)

private class ModelLoadException(cause: Throwable) :
  CodedException("ERR_SMS_MODEL_LOAD", "Could not load the SMS model: ${cause.message}", cause)

/**
 * Runs the bundled student model (sms_student.onnx) with ONNX Runtime Android.
 * Input ids come from the JS feature code (src/sms/model/features.ts); this module only
 * builds the int64 tensors, runs the session and returns the raw logits. Never sees SMS text.
 */
class SmsModelModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SmsModel")

    /** True when the model asset is in this APK. Cheap: doesn't load the session. */
    Function("isAvailable") {
      val context = appContext.reactContext ?: return@Function false
      runCatching { context.assets.open(MODEL_ASSET).close() }.isSuccess
    }

    /** Contents of the bundled version.txt, or null when missing. */
    Function("getModelVersion") {
      val context = appContext.reactContext ?: return@Function null
      runCatching { context.assets.open(VERSION_ASSET).bufferedReader().use { it.readText().trim() } }.getOrNull()
    }

    /**
     * wordIds [n], charIds [n * 16] (row-major), n in 1..96. Resolves { cls: [2], ner: [n * labels] }.
     * Async functions run on the module's background queue, never on the JS thread.
     */
    AsyncFunction("run") { wordIds: DoubleArray, charIds: DoubleArray, n: Int ->
      if (n < 1 || n > MAX_WORDS) throw InvalidModelInputException("n must be in 1..$MAX_WORDS, got $n")
      if (wordIds.size != n) throw InvalidModelInputException("wordIds has ${wordIds.size} values, expected $n")
      if (charIds.size != n * MAX_CHARS) {
        throw InvalidModelInputException("charIds has ${charIds.size} values, expected ${n * MAX_CHARS}")
      }
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val session = SessionHolder.get(context)
      val env = OrtEnvironment.getEnvironment()

      val words = toIds(wordIds, "wordIds")
      val chars = toIds(charIds, "charIds")
      val mask = LongArray(n) { 1L }

      OnnxTensor.createTensor(env, LongBuffer.wrap(words), longArrayOf(1, n.toLong())).use { wordTensor ->
        OnnxTensor.createTensor(env, LongBuffer.wrap(chars), longArrayOf(1, n.toLong(), MAX_CHARS.toLong())).use { charTensor ->
          OnnxTensor.createTensor(env, LongBuffer.wrap(mask), longArrayOf(1, n.toLong())).use { maskTensor ->
            val inputs = mapOf("word_ids" to wordTensor, "char_ids" to charTensor, "mask" to maskTensor)
            session.run(inputs).use { result ->
              mapOf(
                "cls" to floats(result, "cls_logits"),
                "ner" to floats(result, "ner_logits"),
              )
            }
          }
        }
      }
    }
  }

  private fun toIds(values: DoubleArray, name: String): LongArray = LongArray(values.size) { i ->
    val v = values[i]
    if (v < 0 || v != Math.floor(v) || v > Int.MAX_VALUE) throw InvalidModelInputException("$name[$i] is not a valid id")
    v.toLong()
  }

  private fun floats(result: OrtSession.Result, name: String): List<Double> {
    val tensor = result.get(name).orElseThrow { InvalidModelInputException("model has no output $name") } as OnnxTensor
    val buffer = tensor.floatBuffer
    return List(buffer.remaining()) { buffer.get().toDouble() }
  }
}

/**
 * One session per process, created on first use. Shared by the app and the headless SMS
 * task (separate React contexts, same process). OrtSession.run is thread-safe.
 */
private object SessionHolder {
  @Volatile private var session: OrtSession? = null

  fun get(context: Context): OrtSession {
    session?.let { return it }
    synchronized(this) {
      session?.let { return it }
      try {
        val bytes = context.applicationContext.assets.open(MODEL_ASSET).use { it.readBytes() }
        val options = OrtSession.SessionOptions().apply { setIntraOpNumThreads(1) }
        return OrtEnvironment.getEnvironment().createSession(bytes, options).also { session = it }
      } catch (e: Exception) {
        throw ModelLoadException(e)
      }
    }
  }
}
