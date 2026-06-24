import * as vscode from 'vscode';
import * as https from 'https';

let myStatusBarItem: vscode.StatusBarItem;
let refreshTimer: NodeJS.Timeout | undefined;

export function activate(context: vscode.ExtensionContext) {
	console.log('Antigravity Usage extension activated!');

	// Register refresh command (manual click forces sign-in prompt if needed)
	const commandId = 'antigravity-quota-monitor.refresh';
	const disposable = vscode.commands.registerCommand(commandId, () => {
		updateQuota(true);
	});
	context.subscriptions.push(disposable);

	// Create Status Bar Item (aligned to the Left side)
	myStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
	myStatusBarItem.command = commandId;
	context.subscriptions.push(myStatusBarItem);

	// Run silent update on startup
	updateQuota(false);

	// Set refresh timer (every 5 minutes, silent)
	refreshTimer = setInterval(() => updateQuota(false), 5 * 60 * 1000);
}

export function deactivate() {
	if (refreshTimer) {
		clearInterval(refreshTimer);
	}
}

async function updateQuota(forcePrompt: boolean = false) {
	try {
		myStatusBarItem.text = `$(sync~spin) Checking Quota...`;
		myStatusBarItem.show();

		// Get active OAuth session from Antigravity Auth Provider
		// If forcePrompt is true, this will trigger the VS Code sign-in notification
		const session = await vscode.authentication.getSession('antigravity_auth', [
			'https://www.googleapis.com/auth/cloud-platform'
		], { createIfNone: forcePrompt });

		if (!session) {
			myStatusBarItem.text = `$(warning) Quota: Sign in required`;
			myStatusBarItem.tooltip = `Click to sign in and authorize quota display`;
			return;
		}

		const accessToken = session.accessToken;
		const quotaInfo = await fetchQuota(accessToken);

		if (quotaInfo.googleHourly !== undefined && quotaInfo.googleWeekly !== undefined && quotaInfo.claudeWeekly !== undefined) {
			myStatusBarItem.text = `$(graph) Google: W:${quotaInfo.googleWeekly}% | 5H:${quotaInfo.googleHourly}%  Claude: W:${quotaInfo.claudeWeekly}% | 5H:N/A`;
			myStatusBarItem.tooltip = `Google Weekly Limit: ${quotaInfo.googleWeekly}%\nGoogle 5-Hour Limit: ${quotaInfo.googleHourly}%\nClaude Weekly Limit: ${quotaInfo.claudeWeekly}%\nClick to refresh`;
		} else {
			myStatusBarItem.text = `$(graph) Quota OK`;
			myStatusBarItem.tooltip = `Failed to parse specific percentages. Click to refresh.`;
		}

	} catch (e: any) {
		console.error('Failed to update quota:', e);
		myStatusBarItem.text = `$(error) Quota Error`;
		myStatusBarItem.tooltip = `Error: ${e.message || e}\nClick to refresh`;
	}
}

interface QuotaDetails {
	googleWeekly?: string | number;
	googleHourly?: number;
	claudeWeekly?: number;
	claudeHourly?: string;
}

function fetchQuota(accessToken: string, retries = 3): Promise<QuotaDetails> {
	return new Promise((resolve, reject) => {
		const data = JSON.stringify({ project: "" });
		const options = {
			hostname: 'cloudcode-pa.googleapis.com',
			path: '/v1internal:fetchAvailableModels',
			method: 'POST',
			headers: {
				'Authorization': `Bearer ${accessToken}`,
				'Content-Type': 'application/json',
				'Content-Length': data.length,
				'User-Agent': 'Antigravity IDE Quota Monitor'
			}
		};

		const req = https.request(options, (res) => {
			let body = '';
			res.on('data', (chunk) => body += chunk);
			res.on('end', () => {
				if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
					try {
						const responseJson = JSON.parse(body);
						const models = responseJson.models || {};
						const tieredModelIds = responseJson.tieredModelIds || {};

						// Helper to get consumed percentage for a tier or list of models
						const getPercentage = (modelIds: string[]) => {
							if (!modelIds || modelIds.length === 0) return undefined;
							for (const modelId of modelIds) {
								const model = models[modelId];
								if (model && model.quotaInfo) {
									if (model.quotaInfo.remainingFraction !== undefined) {
										return Math.round(model.quotaInfo.remainingFraction * 100);
									} else {
										// If quotaInfo exists but no remainingFraction, limit is fully hit
										return 0; // IDE shows 0% in this state
									}
								}
							}
							return undefined;
						};

						// Google's "5-Hour limit" maps to the `pro` tier.
						// The Google API simply does NOT return the true Weekly Limit (it just mirrors the 5H limit).
						// Therefore, we must display N/A for the Weekly limit to avoid confusion.
						const googleHourly = getPercentage(tieredModelIds.pro);
						const googleWeekly = "N/A";

						// Claude models return the Weekly limit
						const claudeWeekly = getPercentage(['claude-sonnet-4-6', 'claude-opus-4-6-thinking']);
						const claudeHourly = "N/A";

						// Google backend glitch: occasionally returns 100% remaining (1) from stale cache.
						// If we get 100%, and we have retries left, silently retry to hit a good server.
						if (googleHourly === 100 && retries > 0) {
							setTimeout(() => {
								fetchQuota(accessToken, retries - 1).then(resolve).catch(reject);
							}, 1000);
							return;
						}

						resolve({ 
							googleWeekly, 
							googleHourly,
							claudeWeekly,
							claudeHourly
						});
					} catch (err) {
						reject(new Error(`Failed to parse API response: ${err}`));
					}
				} else {
					reject(new Error(`API responded with status code ${res.statusCode}: ${body}`));
				}
			});
		});

		req.on('error', (err) => {
			reject(err);
		});

		req.write(data);
		req.end();
	});
}
