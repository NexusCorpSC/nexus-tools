// Le processeur audio de Nexus Chat : passe les échantillons du micro à la
// page (`lib/chat/voice-client.ts`). Un fichier du site, et pas un `blob:`,
// que la politique de sécurité des scripts refuserait.
class NexusChatCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
}
registerProcessor("nexus-chat-capture", NexusChatCapture);
