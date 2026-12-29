# Local AI setup wizard

Settings > Runtime Config > LLM Strategic AI now starts with a compact **Set up
local AI** button. The four stages guide users through:

1. Select the connection. The AI Lab private gateway is the default, with the
   fixed loopback endpoint and a gateway key kept in memory by default. Direct private
   Ollama, OpenAI-compatible and JEV typed endpoints remain available.
2. Discover and select one or several models. Reachability is metadata, not
   inference. Offline models may be registered for later use.
3. Choose the supported roles. Existing mappings default to keeping their
   current selection; reachable JEV and Qwen are suggested for economy and
   commentary respectively where no mapping exists.
4. Review the planned additions/mappings; optionally run an explicit bounded
   response test; finish to register the models and apply the mappings.

The wizard does not save model-pool entries or role selections before Finish.
Cancel leaves those model settings unchanged. The separate key storage preference applies when continuing from Connection: memory only by default, or explicit unencrypted browser IndexedDB opt-in. The warning is visible beside the checkbox. No key is included in game saves or model pool entries. Existing
custom model names and exact endpoint registrations are retained. The normal
enable switches are not modified; users remain in control of whether to enable
each feature. The advanced sections remain available and independently
collapsed. Nothing is sent to a model for inference unless the user explicitly
tests one or has independently enabled an existing compatible feature. The
local enemy party-picker entry is display-only, not an active controller.

Tests exercise a synthetic authenticated gateway, metadata-only discovery,
capability-filtered selection, explicit inference test, finish and cancellation.
Actual owner browser permissions and live model service readiness are separate
from the isolated tests.
