import { registerRootComponent } from "expo";
import { AppRegistry } from "react-native";
import App from "./src/app/App";
import { smsReceivedTask } from "./src/sms/headlessTask";
import { loadNativeModelBackend } from "./src/sms/model/nativeBackend";
import { setModelBackendLoader } from "./src/sms/model/smsModel";

// On-device SMS model (modules/sms-model). Registered before the headless task so the
// background JS runtime gets it too. Loads lazily on the first SMS; null in Expo Go.
setModelBackendLoader(loadNativeModelBackend);

// Started by the native SMS receiver (modules/sms-listener), also when the app is closed.
AppRegistry.registerHeadlessTask("SmsReceivedTask", () => smsReceivedTask);

registerRootComponent(App);
