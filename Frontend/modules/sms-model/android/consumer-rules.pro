# ONNX Runtime's Java API is called from its JNI library by name: keep it if the app enables R8.
-keep class ai.onnxruntime.** { *; }
