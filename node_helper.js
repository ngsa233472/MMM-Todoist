"use strict";

/* Magic Mirror
 * Module: MMM-Todoist
 *
 * By Chris Brooker
 *
 * MIT Licensed.
 */

const NodeHelper = require("node_helper");

let axios;
let showdown;

try {
	axios = require("axios");
} catch (e) {
	axios = null;
	console.error("MMM-Todoist: missing dependency 'axios'. Run 'npm install' in the module folder.", e && e.message);
}

try {
	showdown = require("showdown");
} catch (e) {
	showdown = null;
	console.error("MMM-Todoist: missing dependency 'showdown'. Run 'npm install' in the module folder.", e && e.message);
}

module.exports = NodeHelper.create({
	start: function() {
		console.log("Starting node helper for: " + this.name);
	},

	socketNotificationReceived: function(notification, payload) {
		if (notification === "FETCH_TODOIST") {
			this.config = payload;
			this.fetchTodos();
		}

		if (notification === "COMPLETE_TODOIST_TASK") {
			this.closeTodo(payload);
		}
	},

	fetchTodos: function() {
		var self = this;
		var accessCode = self.config.accessToken;

		if (!axios) {
			console.error("MMM-Todoist: axios is not available. Please run 'npm install' in modules/MMM-Todoist");
			self.sendSocketNotification("FETCH_ERROR", { error: "Missing dependency: axios" });
			return;
		}

		if (!accessCode || accessCode === "") {
			console.error("MMM-Todoist: AccessToken not set!");
			self.sendSocketNotification("FETCH_ERROR", {
				error: "AccessToken not configured"
			});
			return;
		}

		var url = self.config.apiBase + "/" + self.config.apiVersion + "/" + self.config.todoistEndpoint;
		var params = new URLSearchParams();
		params.append("sync_token", "*");
		params.append("resource_types", self.config.todoistResourceType);

		axios.post(url, params.toString(), {
			headers: {
				"content-type": "application/x-www-form-urlencoded",
				"cache-control": "no-cache",
				"Authorization": "Bearer " + accessCode
			}
		})
		.then(function(response) {
			if (self.config.debug) {
				console.log("MMM-Todoist API Response:", JSON.stringify(response.data, null, 2));
			}

			if (response.status === 200 && response.data) {
				var taskJson = response.data;

				if (!taskJson.items || !Array.isArray(taskJson.items)) {
					console.error("MMM-Todoist: Invalid response format - items array missing");
					self.sendSocketNotification("FETCH_ERROR", {
						error: "Invalid response format"
					});
					return;
				}

				let markdownConverter = null;
				if (showdown) {
					markdownConverter = new showdown.Converter();
				}

				taskJson.items.forEach((item) => {
					if (item.content) {
						if (markdownConverter) {
							item.contentHtml = markdownConverter.makeHtml(item.content);
						} else {
							item.contentHtml = item.content;
						}
					}
				});

				taskJson.accessToken = accessCode;
				self.sendSocketNotification("TASKS", taskJson);
			} else {
				console.error("MMM-Todoist: Unexpected response status: " + response.status);
				self.sendSocketNotification("FETCH_ERROR", {
					error: "Unexpected response status: " + response.status
				});
			}
		})
		.catch(function(error) {
			var errorMessage = "Unknown error";
			if (error.response) {
				errorMessage = "API Error: " + error.response.status + " - " + (error.response.data ? JSON.stringify(error.response.data) : error.message);
				console.error("MMM-Todoist API Error:", error.response.status, error.response.data);
			} else if (error.request) {
				errorMessage = "No response from Todoist API: " + error.message;
				console.error("MMM-Todoist: No response received:", error.message);
			} else {
				errorMessage = "Request setup error: " + error.message;
				console.error("MMM-Todoist Request Error:", error.message);
			}

			self.sendSocketNotification("FETCH_ERROR", {
				error: errorMessage
			});
		});
	},

	closeTodo: function(payload) {
		var self = this;

		if (!axios) {
			self.sendSocketNotification("FETCH_ERROR", {
				error: "Missing dependency: axios"
			});
			return;
		}

		if (!payload || !payload.accessToken || !payload.taskId) {
			self.sendSocketNotification("FETCH_ERROR", {
				error: "Missing access token or task ID for complete"
			});
			return;
		}

		var closeUrl = "https://api.todoist.com/api/v1/tasks/" + payload.taskId + "/close";

		axios.post(closeUrl, {}, {
			headers: {
				"Authorization": "Bearer " + payload.accessToken,
				"Content-Type": "application/json"
			}
		})
		.then(function(response) {
			if (response.status === 200 || response.status === 204) {
				self.sendSocketNotification("TODOIST_TASK_COMPLETED", {
					taskId: payload.taskId
				});
			} else {
				self.sendSocketNotification("FETCH_ERROR", {
					error: "Unexpected complete response status: " + response.status
				});
			}
		})
		.catch(function(error) {
			var errorMessage = "Unknown complete error";
			if (error.response) {
				errorMessage = "Complete API Error: " + error.response.status + " - " + (error.response.data ? JSON.stringify(error.response.data) : error.message);
			} else if (error.request) {
				errorMessage = "No response from Todoist API during complete: " + error.message;
			} else {
				errorMessage = "Complete request setup error: " + error.message;
			}

			self.sendSocketNotification("FETCH_ERROR", {
				error: errorMessage
			});
		});
	}
});
