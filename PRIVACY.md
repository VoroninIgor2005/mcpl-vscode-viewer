# Privacy and data handling

MCPL Viewer does not include an upload service, analytics client, or extension-specific telemetry.

When a file is opened, the extension reads and decodes it in the VS Code extension host, then sends the displayed particle rows to its webview. Gzip-compressed files are decompressed in memory. Selecting **Copy** writes the selected values to the system clipboard.

In a local workspace, processing runs on the local machine. In Remote SSH, WSL, Dev Containers, or another remote workspace, the extension host and files may be remote; VS Code transports the displayed data to the webview through its existing connection.

VS Code, Marketplace services, other extensions, clipboard managers, and remote workspace infrastructure have separate data-handling behavior. This document describes only this extension.
