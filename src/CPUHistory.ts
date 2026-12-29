import * as vscode from 'vscode';
import * as crypto from 'crypto';
import { CPUHistory } from './ViceMonitor.js';
import { NamedViceValue, ViceValue } from './ViceValue.js';
import { SourceLocation } from './DebugInfo.js';

export interface ResolvedCPUHistory
{
	location: SourceLocation | undefined;
	address: number;
	history: CPUHistory;
	instruction: string;
}

export class CPUHistoryProvider implements vscode.WebviewViewProvider
{
	private view?: vscode.WebviewView;
	private history: ResolvedCPUHistory[] = [];

	constructor(private readonly extensionUri: vscode.Uri)
	{
	}

	public resolveWebviewView(webviewView: vscode.WebviewView, context: vscode.WebviewViewResolveContext, token: vscode.CancellationToken): Thenable<void> | void
	{
		this.view = webviewView;

		webviewView.webview.options =
		{
			enableScripts: true,
			localResourceRoots: [
				this.extensionUri
			],
		};

		webviewView.webview.html = this.getHtmlForWebview(webviewView.webview);

		webviewView.webview.onDidReceiveMessage(data => {
			switch (data.type)
			{
				case "refresh":
				{
					const configuration = vscode.workspace.getConfiguration('vice-ca65-debug');
					vscode.debug.activeDebugSession?.customRequest("history", { count: configuration.get('cpuHistory', 10000) }).then(history =>
					{
						this.history = history;
						this.view?.webview.postMessage({ type: "history", history: history });
					});
					break;
				}

				case "current":
					this.view?.webview.postMessage({ type: "history", history: this.history });
					break;

				case "goto":
				{
					const uri = vscode.Uri.file(data.file);
					vscode.workspace.openTextDocument(uri).then(doc =>
					{
						vscode.window.showTextDocument(doc).then(editor =>
						{
							const position = new vscode.Position(data.line - 1, 0);
							editor.revealRange(new vscode.Range(position, position));
							editor.selection = new vscode.Selection(position, position);
						});
					});
					break;
				}
			}
		});
	}

	private getHtmlForWebview(webview: vscode.Webview)
	{
		const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "main.js"));
		const styleResetUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "reset.css"));
		const styleVSCodeUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "vscode.css"));
		const styleMainUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "main.css"));

		const nonce = crypto.randomBytes(16).toString("base64");

		return `<!DOCTYPE html>
			<html lang = "en>
			<head>
				<meta charset="UTF-8">
				<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
				<meta name="viewport" content="width=device-width, initial-scale=1.0">

				<link href="${styleResetUri}" rel="stylesheet">
				<link href="${styleVSCodeUri}" rel="stylesheet">
				<link href="${styleMainUri}" rel="stylesheet">

				<title>CPU history</title>
			</head>
			<body>
				<div class="controls-container">
					<button class="refresh-button">Refresh</button>
				</div>
				<div id="history" class="table-outer">
					<table>
						<thead>
							<tr>
								<th scope="col">Address</th>
								<th scope="col">File</th>
								<th scope="col">Line</th>
								<th scope="col">A</th>
								<th scope="col">X</th>
								<th scope="col">Y</th>
								<th scope="col">Flags</th>
								<th scope="col">Instruction</th>
							</tr>
						</thead>
						<tbody id="historyBody"></tbody>
					</table>
				</div>
				<script nonce="${nonce}" src="${scriptUri}"></script>
			</body>
			</html>`;
	}
};
