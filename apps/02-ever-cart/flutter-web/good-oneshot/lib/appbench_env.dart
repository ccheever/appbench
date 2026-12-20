// AppBench Flutter environment & storage bridge (Web + macOS/iOS safe via conditional imports).
export 'appbench_env_stub.dart'
    if (dart.library.io) 'appbench_env_io.dart'
    if (dart.library.js_interop) 'appbench_env_web.dart';
