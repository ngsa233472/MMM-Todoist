/* global Module */

/* Magic Mirror
 * Module: MMM-Todoist
 *
 * By Chris Brooker
 *
 * MIT Licensed.
 */

/*
 * Update by mabahj 24/11/2019
 * - Added support for labels in addtion to projects
 * Update by AgP42 the 18/07/2018
 * Modification added :
 * - Management of a PIR sensor with the module MMM-PIR-Sensor (by PaViRo). In case PIR module detect no user,
 * the update of the ToDoIst is stopped and will be requested again at the return of the user
 * - Management of the "module.hidden" by the core system : same behaviour as "User_Presence" by the PIR sensor
 * - Add "Loading..." display when the infos are not yet loaded from the server
 * - Possibility to add the last update time from server at the end of the module.
 * This can be configured using "displayLastUpdate" and "displayLastUpdateFormat"
 * - Possibility to display long task on several lines(using the code from default module "calendar".
 * This can be configured using "wrapEvents" and "maxTitleLength"
 *
 * // Update 27/07/2018 :
 * - Correction of start-up update bug
 * - correction of regression on commit #28 for tasks without dueDate
 * */

//UserPresence Management (PIR sensor)
var UserPresence = true; //true by default, so no impact for user without a PIR sensor

Module.register("MMM-Todoist", {

		defaults: {
		maximumEntries: 10,
		projects: [],
		blacklistProjects: false,
	    	labels: [],
		updateInterval: 10 * 60 * 1000, // every 10 minutes,
		fade: true,
		fadePoint: 0.25,
		fadeMinimumOpacity: 0.25,
		sortType: "todoist",

		//New config from AgP42
		displayLastUpdate: false, //add or not a line after the tasks with the last server update time
		displayLastUpdateFormat: "dd - HH:mm:ss", //format to display the last update. See Moment.js documentation for all display possibilities
		maxTitleLength: 25, //10 to 50. Value to cut the line if wrapEvents: true
		wrapEvents: false, // wrap events to multiple lines breaking at maxTitleLength
		displayTasksWithoutDue: true, // Set to false to not print tasks without a due date
		displayTasksWithinDays: -1, // If >= 0, do not print tasks with a due date more than this number of days into the future (e.g., 0 prints today and overdue)
		// 2019-12-31 by thyed
		displaySubtasks: true, // set to false to exclude subtasks
		displayAvatar: false,
		showProject: true,
		projectColors: {
			30:'#b8256f',
			31:'#db4035',
			32:'#ff9933',
			33:'#fad000',
			34:'#afb83b',
			35:'#7ecc49',
			36:'#299438',
			37:'#6accbc',
			38:'#158fad',
			39:'#14aaf5',
			40:'#96c3eb',
			41:'#4073ff',
			42:'#884dff',
			43:'#af38eb',
			44:'#eb96eb',
			45:'#e05194',
			46:'#ff8d85',
			47:'#808080',
			48:'#b8b8b8',
			49:'#ccac93'
		},

		//This has been designed to use the Todoist Sync API v1.
		apiVersion: "v1",
		apiBase: "https://api.todoist.com/api",
		todoistEndpoint: "sync",

		todoistResourceType: "[\"items\", \"projects\", \"collaborators\", \"user\", \"labels\"]",

		debug: false
	},

	getStyles: function () {
		return ["MMM-Todoist.css"];
	},
	getTranslations: function () {
		return {
			en: "translations/en.json",
			de: "translations/de.json",
			nb: "translations/nb.json"
		};
	},

	start: function () {
		var self = this;
		Log.info("Starting module: " + this.name);

		this.updateIntervalID = 0;
		this.ModuleToDoIstHidden = false;
		this.title = "Loading...";
		this.loaded = false;

		if (this.config.accessToken === "") {
			Log.error("MMM-Todoist: AccessToken not set!");
			return;
		}

		if (this.config.lists !== undefined) {
			if (this.config.lists.length > 0) {
				this.config.projects = this.config.lists;
			}
		}

		this.userList = typeof this.config.projects !== "undefined" ?
			JSON.parse(JSON.stringify(this.config.projects)) : [];

		this.sendSocketNotification("FETCH_TODOIST", this.config);

		this.updateIntervalID = setInterval(function () {
			self.sendSocketNotification("FETCH_TODOIST", self.config);
		}, this.config.updateInterval);
	},

	suspend: function () {
		this.ModuleToDoIstHidden = true;
		this.GestionUpdateIntervalToDoIst();
	},

	resume: function () {
		this.ModuleToDoIstHidden = false;
		this.GestionUpdateIntervalToDoIst();
	},

	notificationReceived: function (notification, payload) {
		if (notification === "USER_PRESENCE") {
			UserPresence = payload;
			this.GestionUpdateIntervalToDoIst();
		}
	},

	GestionUpdateIntervalToDoIst: function () {
		if (UserPresence === true && this.ModuleToDoIstHidden === false) {
			var self = this;
			this.sendSocketNotification("FETCH_TODOIST", this.config);
			if (this.updateIntervalID === 0) {
				this.updateIntervalID = setInterval(function () {
					self.sendSocketNotification("FETCH_TODOIST", self.config);
				}, this.config.updateInterval);
			}
		} else {
			Log.log("User not present or module hidden: stopping update for " + this.name + " project: " + this.config.projects);
			clearInterval(this.updateIntervalID);
			this.updateIntervalID = 0;
		}
	},

	shorten: function (string, maxLength, wrapEvents) {
		if (typeof string !== "string") {
			return "";
		}

		if (wrapEvents === true) {
			var temp = "";
			var currentLine = "";
			var words = string.split(" ");
			for (var i = 0; i < words.length; i++) {
				var word = words[i];
				if (currentLine.length + word.length < (typeof maxLength === "number" ? maxLength : 25) - 1) {
					currentLine += (word + " ");
				} else {
					if (currentLine.length > 0) {
						temp += (currentLine + "<br>" + word + " ");
					} else {
						temp += (word + "<br>");
					}
					currentLine = "";
				}
			}
			return (temp + currentLine).trim();
		} else {
			if (maxLength && typeof maxLength === "number" && string.length > maxLength) {
				return string.trim().slice(0, maxLength) + "&hellip;";
			} else {
				return string.trim();
			}
		}
	},

	socketNotificationReceived: function (notification, payload) {
		if (notification === "TASKS") {
			this.filterTodoistData(payload);

			if (this.config.displayLastUpdate) {
				this.lastUpdate = Date.now() / 1000;
				Log.log("ToDoIst update OK, project : " + this.config.projects + " at : " + moment.unix(this.lastUpdate).format(this.config.displayLastUpdateFormat));
			}

			this.loaded = true;
			this.updateDom(1000);
		} else if (notification === "TODOIST_TASK_COMPLETED") {
			this.sendSocketNotification("FETCH_TODOIST", this.config);
		} else if (notification === "FETCH_ERROR") {
			Log.error("Todoist Error. Could not fetch todos: " + payload.error);
		}
	},

	filterTodoistData: function (tasks) {
		var self = this;
		var items = [];
		var labelIds = [];

		if (tasks == undefined) {
			return;
		}
		if (tasks.accessToken != self.config.accessToken) {
			return;
		}
		if (tasks.items == undefined) {
			return;
		}

		if (this.config.blacklistProjects) {
			this.config.projects = [];
			tasks.projects.forEach(project => {
				if(this.userList.includes(project.id)) {
					return;
				}
				this.config.projects.push(project.id);
			});
			if(self.config.debug) {
				console.log("MMM-Todoist: original list of projects was blacklisted.\n" +
					"Only considering the following projects:");
				console.log(this.config.projects);
			}
		}
		if (self.config.labels.length > 0 && tasks.labels != undefined) {
			for (let apiLabel of tasks.labels) {
				for (let configLabelName of self.config.labels) {
					if ((apiLabel.name && configLabelName && apiLabel.name.toLowerCase() === String(configLabelName).toLowerCase()) || String(apiLabel.id) === String(configLabelName)) {
						labelIds.push(apiLabel.id);
						break;
					}
				}
			}
		}
		if (self.config.displayTasksWithinDays > -1 || !self.config.displayTasksWithoutDue) {
			tasks.items = tasks.items.filter(function (item) {
				if (item.due === null) {
					return self.config.displayTasksWithoutDue;
				}

				var oneDay = 24 * 60 * 60 * 1000;
				var dueDateTime = self.parseDueDate(item.due.date);
				var dueDate = new Date(dueDateTime.getFullYear(), dueDateTime.getMonth(), dueDateTime.getDate());
				var now = new Date();
				var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
				var diffDays = Math.floor((dueDate - today) / (oneDay));
				return diffDays <= self.config.displayTasksWithinDays;
			});
		}

		tasks.items.forEach(function (item) {
			if (item.parent_id!=null && !self.config.displaySubtasks) { return; }

			if (self.config.labels.length === 0 && self.config.projects.length === 0) {
				items.push(item);
				return;
			}

			if (self.config.labels.length > 0 && item.labels.length > 0) {
				for (let itemLabelId of item.labels) {
					if (labelIds.includes(itemLabelId) || self.config.labels.includes(itemLabelId) || self.config.labels.includes(String(itemLabelId))) {
						items.push(item);
						return;
					}
				}
			}

			if (self.config.projects.length>0){
				self.config.projects.forEach(function (project) {
					if (item.project_id == project) {
						items.push(item);
						return;
					}
				});
			}
		});

		if (self.config.debug) {
			console.log("%c *** PROJECT -- ID ***", "background: #222; color: #bada55");
			tasks.projects.forEach(project => {
				console.log("%c" + project.name + " -- " + project.id, "background: #222; color: #bada55");
			});
		}

		items.forEach(function (item) {
			if (item.due === null) {
				item.due = {};
				item.due["date"] = "2100-12-31";
				item.all_day = true;
			}
			item.date = self.parseDueDate(item.due.date);
			if (item.due.date.length > 10) {
				item.all_day = false;
			} else {
				item.all_day = true;
			}
		});

		var sorteditems;
		switch (self.config.sortType) {
		case "todoist":
			sorteditems = self.sortByTodoist(items);
			break;
		case 'priority':
			sorteditems = self.sortByPriority(items);
			break;
		case "dueDateAsc":
			sorteditems = self.sortByDueDateAsc(items);
			break;
		case "dueDateDesc":
			sorteditems = self.sortByDueDateDesc(items);
			break;
		case "dueDateDescPriority":
			sorteditems = self.sortByDueDateDescPriority(items);
			break;
		default:
			sorteditems = self.sortByTodoist(items);
			break;
		}

		items = sorteditems.slice(0, this.config.maximumEntries);

		this.tasks = {
			"items": items,
			"projects": tasks.projects || [],
			"collaborators": tasks.collaborators || []
		};
	},

	parseDueDate: function (date) {
		let [year, month, day, hour = 0, minute = 0, second = 0] = date.split(/\D/).map(Number);
		if (date[date.length -1] === "Z") {
			return new Date(Date.UTC(year, month - 1, day, hour, minute, second));
		}
		return new Date(year, month - 1, day, hour, minute, second);
	},
	sortByTodoist: function (itemstoSort) {
		itemstoSort.sort(function (a, b) {
			if (!a.parent_id && !b.parent_id) {
				return a.id - b.id;
			} else if (a.parent_id === b.parent_id) {
				return a.child_order - b.child_order;
			} else if (a.parent_id === b.id) {
				return 1;
			} else if (b.parent_id === a.id) {
				return -1;
			} else if (!a.parent_id) {
				return a.id - b.parent_id;
			} else if (!b.parent_id) {
				return a.parent_id - b.id;
			} else {
				return a.parent_id - b.parent_id;
			}
		});
		return itemstoSort;
	},
	sortByDueDateAsc: function (itemstoSort) {
		itemstoSort.sort(function (a, b) {
			return a.date - b.date;
		});
		return itemstoSort;
	},
	sortByDueDateDesc: function (itemstoSort) {
		itemstoSort.sort(function (a, b) {
			return b.date - a.date;
		});
		return itemstoSort;
	},
	sortByPriority: function (itemstoSort) {
		itemstoSort.sort(function (a, b) {
			return b.priority - a.priority;
		});
		return itemstoSort;
	},
	sortByDueDateDescPriority: function (itemstoSort) {
		itemstoSort.sort(function (a, b) {
			if (a.date > b.date) return 1;
			if (a.date < b.date) return -1;
			if (a.priority < b.priority) return 1;
			if (a.priority > b.priority) return -1;
		});
		return itemstoSort;
    	},
	createCell: function(className, innerHTML) {
		var cell = document.createElement("div");
		cell.className = "divTableCell " + className;
		cell.innerHTML = innerHTML;
		return cell;
	},
	addPriorityIndicatorCell: function(item) {
		var className = "priority ";
		switch (item.priority) {
			case 4:
				className += "priority1";
				break;
			case 3:
				className += "priority2";
				break;
			case 2:
				className += "priority3";
				break;
			default:
				className = "";
				break;
		}
		return this.createCell(className, "&nbsp;");
	},
	addColumnSpacerCell: function() {
		return this.createCell("spacerCell", "&nbsp;");
	},
	addTodoTextCell: function(item) {
		var taskText = "";
		if (item.contentHtml) {
			var temp = document.createElement('div');
			temp.innerHTML = item.contentHtml;
			var para = temp.getElementsByTagName('p');
			if (para && para.length > 0) {
				taskText = para[0].innerHTML;
			} else {
				taskText = temp.textContent || temp.innerText || item.content || "";
			}
		} else {
			taskText = item.content || "";
		}
		if (this.config.sortType === "todoist" && item.parent_id) {
			taskText = '- ' + taskText;
		}
		return this.createCell("title bright alignLeft", this.shorten(taskText, this.config.maxTitleLength, this.config.wrapEvents));
	},
	addDueDateCell: function(item) {
		var className = "bright align-right dueDate ";
		var innerHTML = "";
		var oneDay = 24 * 60 * 60 * 1000;
		var dueDateTime = this.parseDueDate(item.due.date);
		var dueDate = new Date(dueDateTime.getFullYear(), dueDateTime.getMonth(), dueDateTime.getDate());
		var now = new Date();
		var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
		var diffDays = Math.floor((dueDate - today) / (oneDay));
		var diffMonths = (dueDate.getFullYear() * 12 + dueDate.getMonth()) - (now.getFullYear() * 12 + now.getMonth());

		if (diffDays < -1) {
			innerHTML = dueDate.toLocaleDateString(config.language, {"month": "short"}) + " " + dueDate.getDate();
			className += "xsmall todoDueOverdue";
		} else if (diffDays === -1) {
			innerHTML = this.translate("YESTERDAY");
			className += "xsmall todoDueOverdue";
		} else if (diffDays === 0) {
			innerHTML = this.translate("TODAY");
			if (item.all_day || dueDateTime >= now) {
				className += "todoDueToday";
			} else {
				className += "todoDueOverdue";
			}
		} else if (diffDays === 1) {
			innerHTML = this.translate("TOMORROW");
			className += "xsmall todoDueTomorrow";
		} else if (diffDays < 7) {
			innerHTML = dueDate.toLocaleDateString(config.language, {"weekday": "short"});
			className += "xsmall";
		} else if (diffMonths < 7 || dueDate.getFullYear() == now.getFullYear()) {
			innerHTML = dueDate.toLocaleDateString(config.language, {"month": "short"}) + " " + dueDate.getDate();
			className += "xsmall";
		} else if (item.due.date === "2100-12-31") {
			innerHTML = "";
			className += "xsmall";
		} else {
			innerHTML = dueDate.toLocaleDateString(config.language, {"month": "short"}) + " " + dueDate.getDate() + " " + dueDate.getFullYear();
			className += "xsmall";
		}

		if (innerHTML !== "" && !item.all_day) {
			function formatTime(d) {
				function z(n) {
					return (n < 10 ? "0" : "") + n;
				}
				var h = d.getHours();
				var m = z(d.getMinutes());
				if (config.timeFormat == 12) {
					return " " + (h % 12 || 12) + ":" + m + (h < 12 ? " AM" : " PM");
				} else {
					return " " + h + ":" + m;
				}
			}
			innerHTML += formatTime(dueDateTime);
		}
		return this.createCell(className, innerHTML);
	},

	addDeleteCell: function(item) {
		var cell = document.createElement("div");
		cell.className = "divTableCell todoDeleteCell";

		var button = document.createElement("button");
		button.className = "todoDeleteButton";
		button.innerHTML = "&nbsp;";
		button.title = "Mark task as completed";
		button.setAttribute("aria-label", "Complete task");

		button.addEventListener("click", (event) => {
			event.stopPropagation();

			var confirmed = confirm("Mark \"" + (item.content || "this task") + "\" as completed?");
			if (!confirmed) {
				return;
			}

			this.sendSocketNotification("COMPLETE_TODOIST_TASK", {
				accessToken: this.config.accessToken,
				taskId: item.id
			});
		});

		cell.appendChild(button);
		return cell;
	},
	addProjectCell: function(item) {
		var project = this.tasks.projects.find(p => p.id === item.project_id);
		if (!project) {
			return this.createCell("xsmall", "");
		}
		var projectcolor = this.config.projectColors[project.color] || "#cccccc";
		var innerHTML = "<span class='projectcolor' style='color: " + projectcolor + "; background-color: " + projectcolor + "'></span>" + (project.name || "");
		return this.createCell("xsmall", innerHTML);
	},
	addAssigneeAvatorCell: function(item, collaboratorsMap) {
		var avatarImg = document.createElement("img");
		avatarImg.className = "todoAvatarImg";
		var colIndex = collaboratorsMap.get(item.responsible_uid);
		if (typeof colIndex !== "undefined" && this.tasks.collaborators && this.tasks.collaborators[colIndex] && this.tasks.collaborators[colIndex].image_id != null) {
			avatarImg.src = "https://dcff1xvirvpfp.cloudfront.net/" + this.tasks.collaborators[colIndex].image_id + "_big.jpg";
		} else {
			avatarImg.src = "/modules/MMM-Todoist/1x1px.png";
		}

		var cell = this.createCell("", "");
		cell.appendChild(avatarImg);
		return cell;
	},
	getDom: function () {
		if (this.config.hideWhenEmpty && (!this.tasks || !this.tasks.items || this.tasks.items.length === 0)) {
			return null;
		}

		var wrapper = document.createElement("div");
		if (!this.loaded) {
			wrapper.innerHTML = "Loading...";
			wrapper.className = "dimmed light small";
			return wrapper;
		}

		var divTable = document.createElement("div");
		divTable.className = "divTable normal small light";

		var divBody = document.createElement("div");
		divBody.className = "divTableBody";

		if (this.tasks === undefined || !this.tasks.items) {
			return wrapper;
		}

		var collaboratorsMap = new Map();
		if (this.tasks.collaborators && Array.isArray(this.tasks.collaborators)) {
			for (var value=0; value < this.tasks.collaborators.length; value++) {
				if (this.tasks.collaborators[value] && this.tasks.collaborators[value].id) {
					collaboratorsMap.set(this.tasks.collaborators[value].id, value);
				}
			}
		}

		this.tasks.items.forEach(item => {
			var divRow = document.createElement("div");
			divRow.className = "divTableRow";
			divRow.appendChild(this.addDeleteCell(item));
			divRow.appendChild(this.addColumnSpacerCell());
			divRow.appendChild(this.addPriorityIndicatorCell(item));
			divRow.appendChild(this.addColumnSpacerCell());
			divRow.appendChild(this.addTodoTextCell(item));
			divRow.appendChild(this.addDueDateCell(item));

			if (this.config.showProject) {
				divRow.appendChild(this.addColumnSpacerCell());
				divRow.appendChild(this.addProjectCell(item));
			}

			if (this.config.displayAvatar) {
				divRow.appendChild(this.addAssigneeAvatorCell(item, collaboratorsMap));
			}

			divBody.appendChild(divRow);
		});

		divTable.appendChild(divBody);
		wrapper.appendChild(divTable);

		if (this.config.fade && this.config.fadePoint < 1) {
			divTable.querySelectorAll('.divTableRow').forEach((row, i, rows) => row.style.opacity = Math.max(0, Math.min(1 - ((((i + 1) * (1 / (rows.length))) - this.config.fadePoint) / (1 - this.config.fadePoint)) * (1 - this.config.fadeMinimumOpacity), 1)));
		}

		if (this.config.displayLastUpdate) {
			var updateinfo = document.createElement("div");
			updateinfo.className = "xsmall light align-left";
			updateinfo.innerHTML = "Update : " + moment.unix(this.lastUpdate).format(this.config.displayLastUpdateFormat);
			wrapper.appendChild(updateinfo);
		}

		if (this.config.debug) {
			var projectsids = document.createElement("div");
			projectsids.className = "xsmall light align-left";
			projectsids.innerHTML = "<span>*** PROJECT -- ID ***</span><br />";
			this.tasks.projects.forEach(project => {
				projectsids.innerHTML += "<span>" + project.name + " -- " + project.id + "</span><br />";
			});
			wrapper.appendChild(projectsids);
		}
		return wrapper;
	}

});
