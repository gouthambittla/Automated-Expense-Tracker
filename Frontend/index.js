import { registerRootComponent } from "expo";
import { AppRegistry } from "react-native";
import App from "./src/app/App";
import { smsReceivedTask } from "./src/sms/headlessTask";

// Started by the native SMS receiver (modules/sms-listener), also when the app is closed.
AppRegistry.registerHeadlessTask("SmsReceivedTask", () => smsReceivedTask);

registerRootComponent(App);
