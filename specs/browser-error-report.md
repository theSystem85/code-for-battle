# Browser error report

FEAT-64a941a2ce224e7b8b02544551ff87ec

The bottom of the sidebar has a **Browser error report** button after **About the Game**. It opens a local report with timestamps, the build version, messages, and available stacks. **Copy report** copies the text. If clipboard access is unavailable, the text is selected for manual copying.

Capture starts before game initialization. The report retains up to two sessions that recorded errors, with 80 distinct entries per session and a count for consecutive identical entries. It records `console.error`, uncaught JavaScript and resource errors, and unhandled promise rejections. Errors are written to IndexedDB as they occur. They are never uploaded. A WebKit process termination can only leave records that committed before termination.

To verify, emit a console error, reload the page, open the report, and copy it. Confirm the previous session's message and timestamp appear after pasting.
