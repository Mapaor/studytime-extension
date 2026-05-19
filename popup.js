const STORAGE_KEY = "focus_tasks_v1";
const EXTRA_TIME_MINUTES = 10;
const MINUTE_STEPS = Array.from({ length: 24 }, (_, i) => (i + 1) * 0.1);

const taskInput = document.getElementById("taskInput");
const addTaskButton = document.getElementById("addTaskButton");
const tasksList = document.getElementById("tasks");
const emptyState = document.getElementById("emptyState");

const overlay = document.getElementById("sessionOverlay");
const closeOverlay = document.getElementById("closeOverlay");
const overlayTitle = document.getElementById("overlayTitle");
const timerDisplay = document.getElementById("timerDisplay");
const minuteSelect = document.getElementById("minuteSelect");
const primaryAction = document.getElementById("primaryAction");
const primaryIcon = document.getElementById("primaryIcon");
const primaryLabel = document.getElementById("primaryLabel");
const progress = document.querySelector(".progress");
const progressFill = document.getElementById("progressFill");
const completionMessage = document.getElementById("completionMessage");

const finishDialog = document.getElementById("finishDialog");
const dialogTitle = document.getElementById("dialogTitle");
const resumeDialog = document.getElementById("resumeDialog");
const completeTask = document.getElementById("completeTask");
const abandonTask = document.getElementById("abandonTask");

let tasks = [];
let activeIndex = null;
let sessionOpen = false;
let sessionRunning = false;
let remainingSeconds = 0;
let totalSeconds = 0;
let timerId = null;
let timerStartTimestamp = null;

const runtimeApi = typeof browser !== "undefined" ? browser : chrome;
const sendRuntimeMessage = (message) =>
	new Promise((resolve) => {
		try {
			const maybePromise = runtimeApi.runtime.sendMessage(message, (response) => resolve(response));
			if (maybePromise && typeof maybePromise.then === "function") {
				maybePromise.then(resolve).catch(() => resolve(null));
			}
		} catch (error) {
			resolve(null);
		}
	});

const PLAY_CIRCLE_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2.5 -413 442 442" fill="currentColor" aria-hidden="true">
	<path d="M219 27 L219 27 Q129 27 64.5 -37.5 Q0 -102 0 -192 Q0 -282 64 -346.5 Q128 -411 218 -411 L218 -411 Q307 -411 372 -346 Q437 -281 437 -192 L437 -192 Q437 -102 372.5 -37.5 Q308 27 219 27 ZM90 -63 Q143 -10 219 -10 Q295 -10 348 -63 Q401 -116 401 -192 Q401 -268 347.5 -321 Q294 -374 218 -374 Q142 -374 89.5 -321 Q37 -268 37 -192 Q37 -116 90 -63 ZM296 -181 L181 -113 Q174 -108 167 -111.5 Q160 -115 160 -122 L160 -122 L160 -262 Q160 -269 167 -272 Q174 -275 181 -271 L181 -271 L296 -202 Q302 -198 302 -191.5 Q302 -185 296 -181 L296 -181 Z" />
</svg>`;

const XMARK_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2.75 -365 346 346" fill="currentColor" aria-hidden="true">
	<path d="M6 -55 L6 -55 L143 -192 L6 -329 Q-7 -342 6 -356 Q19 -370 33 -356 L33 -356 L170 -219 L307 -356 Q320 -370 334 -356 L334 -356 Q348 -343 334 -329 L334 -329 L197 -192 L334 -55 Q347 -42 334 -28 L334 -28 Q320 -14 307 -28 L307 -28 L170 -165 L33 -28 Q20 -16 6 -28 L6 -28 Q-8 -41 6 -55 Z" />
</svg>`;

const CHECKMARK_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -378.5 373 373" fill="currentColor" aria-hidden="true">
	<path d="M140 -9 L140 -9 Q127 -9 117 -21 L117 -21 L6 -163 Q0 -170 0 -179 L0 -179 Q0 -199 21 -199 L21 -199 Q32 -199 39 -188 L39 -188 L139 -58 L331 -364 Q338 -375 350 -375 L350 -375 Q369 -375 369 -356 L369 -356 Q369 -348 364 -340 L364 -340 L161 -21 Q154 -9 140 -9 Z" />
</svg>`;

const STOP_SQUARE_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
	<rect x="6" y="6" width="12" height="12" rx="2" />
</svg>`;

const formatTime = (seconds) => {
	const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
	const secs = String(seconds % 60).padStart(2, "0");
	return `${minutes}:${secs}`;
};

const playCompletionSound = () => {
	try {
		const audio = new Audio("completed.mp3");
		audio.volume = 0.8;
		audio.play().catch(() => {});
	} catch (error) {
		// Ignore audio errors (e.g., autoplay restrictions)
	}
};

const persistTasks = () => {
	localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
};

const loadTasks = () => {
	const stored = localStorage.getItem(STORAGE_KEY);
	if (!stored) return;
	try {
		const parsed = JSON.parse(stored);
		if (Array.isArray(parsed)) {
			tasks = parsed.map((item) => ({
				title: item.title || "",
				minutes: Number(item.minutes) || 30,
				isCompleted: Boolean(item.isCompleted),
			}));
		}
	} catch (error) {
		console.warn("Failed to load tasks", error);
	}
};

const buildMinuteSelect = () => {
	minuteSelect.innerHTML = "";
	MINUTE_STEPS.forEach((value) => {
		const option = document.createElement("option");
		option.value = String(value);
		option.textContent = `${String(value).padStart(2, "0")}:00`;
		minuteSelect.appendChild(option);
	});
};

const renderTasks = () => {
	tasksList.innerHTML = "";
	emptyState.style.display = tasks.length ? "none" : "block";

	tasks.forEach((task, index) => {
		const card = document.createElement("li");
		card.className = `task-card${task.isCompleted ? " completed" : ""}`;

		const content = document.createElement("div");
		const title = document.createElement("h3");
		title.textContent = task.title;
		const subtitle = document.createElement("p");
		subtitle.textContent = `${task.minutes} min de concentracio`;
		content.append(title, subtitle);

		const actions = document.createElement("div");
		actions.className = "task-actions";

		const play = document.createElement("button");
		play.type = "button";
		play.className = "icon";
		play.innerHTML = PLAY_CIRCLE_SVG;
		play.disabled = task.isCompleted;
		play.addEventListener("click", () => openSession(index));

		const remove = document.createElement("button");
		remove.type = "button";
		remove.className = "icon x-icon";
		remove.innerHTML = XMARK_SVG;
		remove.addEventListener("click", () => removeTask(index));

		actions.append(play, remove);
		card.append(content, actions);
		tasksList.appendChild(card);
	});
};

const addTask = () => {
	const value = taskInput.value.trim();
	if (!value) return;
	tasks.unshift({ title: value, minutes: 30, isCompleted: false });
	taskInput.value = "";
	persistTasks();
	renderTasks();
};

const removeTask = (index) => {
	if (activeIndex === index) {
		closeSession();
	}
	tasks.splice(index, 1);
	persistTasks();
	renderTasks();
};

const openSession = (index) => {
	const task = tasks[index];
	activeIndex = index;
	sessionOpen = true;
	sessionRunning = false;
	remainingSeconds = task.minutes * 60;
	totalSeconds = remainingSeconds;
	minuteSelect.value = String(task.minutes);
	timerStartTimestamp = null;

	overlayTitle.textContent = task.title;
	overlay.classList.add("active");
	overlay.setAttribute("aria-hidden", "false");
	sendRuntimeMessage({
		type: "open-session",
		activeIndex,
		remainingSeconds,
		totalSeconds,
	});
	updateOverlay();
};

const closeSession = () => {
	clearInterval(timerId);
	timerId = null;
	timerStartTimestamp = null;
	sessionOpen = false;
	sessionRunning = false;
	activeIndex = null;
	remainingSeconds = 0;
	totalSeconds = 0;
	overlay.classList.remove("active");
	overlay.setAttribute("aria-hidden", "true");
	completionMessage.classList.remove("active");
	progress.classList.remove("active");
	sendRuntimeMessage({ type: "close-session" });
};

const startTimer = () => {
	if (activeIndex === null || sessionRunning) return;

	const task = tasks[activeIndex];
	const isSessionComplete = task.isCompleted && remainingSeconds === 0;
	totalSeconds = (isSessionComplete ? EXTRA_TIME_MINUTES : task.minutes) * 60;
	if (remainingSeconds === 0 || remainingSeconds > totalSeconds) {
		remainingSeconds = totalSeconds;
	}

	clearInterval(timerId);
	timerStartTimestamp = Date.now();
	sendRuntimeMessage({
		type: "start-session",
		activeIndex,
		durationSeconds: totalSeconds,
	});
	sessionRunning = true;
	updateOverlay();
	startTimerTicker();
};

const resumeTimer = () => {
	if (activeIndex === null || remainingSeconds === 0) return;
	clearInterval(timerId);
	timerStartTimestamp = Date.now();
	sendRuntimeMessage({
		type: "start-session",
		activeIndex,
		durationSeconds: remainingSeconds,
	});
	sessionRunning = true;
	updateOverlay();
	startTimerTicker();
};

const openFinishDialog = () => {
	dialogTitle.textContent = tasks[activeIndex]?.title || "";
	finishDialog.classList.add("active");
	finishDialog.setAttribute("aria-hidden", "false");
};

const closeFinishDialog = () => {
	finishDialog.classList.remove("active");
	finishDialog.setAttribute("aria-hidden", "true");
};

const finishSession = (shouldComplete) => {
	sessionRunning = false;
	if (activeIndex !== null) {
		tasks[activeIndex].isCompleted = shouldComplete;
	}
	persistTasks();
	renderTasks();
	closeFinishDialog();
	closeSession();
};

const startTimerTicker = () => {
	clearInterval(timerId);
	timerId = setInterval(() => {
		if (!sessionRunning) return;
		const elapsedSeconds = Math.floor((Date.now() - (timerStartTimestamp || Date.now())) / 1000);
		remainingSeconds = Math.max(0, totalSeconds - elapsedSeconds);
		if (remainingSeconds === 0) {
			clearInterval(timerId);
			timerId = null;
			sessionRunning = false;
			tasks[activeIndex].isCompleted = true;
			persistTasks();
			renderTasks();
				playCompletionSound();
			sendRuntimeMessage({ type: "complete-session" });
		}
		updateOverlay();
	}, 1000);
};

const restoreSessionFromBackground = async () => {
	const state = await sendRuntimeMessage({ type: "get-state" });
	if (!state || state.activeIndex === null || !tasks[state.activeIndex]) return;

	activeIndex = state.activeIndex;
	sessionOpen = state.sessionOpen;
	sessionRunning = state.running;
	remainingSeconds = state.remainingSeconds;
	totalSeconds = state.durationSeconds || remainingSeconds;
	timerStartTimestamp = state.startTimestamp;

	if (sessionOpen) {
		minuteSelect.value = String(tasks[activeIndex].minutes);
		overlayTitle.textContent = tasks[activeIndex].title;
		overlay.classList.add("active");
		overlay.setAttribute("aria-hidden", "false");
	}

	if (sessionRunning) {
		startTimerTicker();
	}
	updateOverlay();
};

const updateOverlay = () => {
	if (!sessionOpen) return;
	const task = tasks[activeIndex];
	const isSessionComplete = task.isCompleted && remainingSeconds === 0;
	const idleLabel = `${String(isSessionComplete ? EXTRA_TIME_MINUTES : task.minutes).padStart(2, "0")}:00`;
	const label = sessionRunning ? formatTime(remainingSeconds) : idleLabel;
	timerDisplay.textContent = label;

	primaryLabel.textContent = sessionRunning ? "Finalitzar" : (isSessionComplete ? "Temps extra" : "Inicia");
	if (sessionRunning) {
		primaryIcon.innerHTML = STOP_SQUARE_SVG;
	} else {
		primaryIcon.textContent = "▶";
	}
	closeOverlay.disabled = sessionRunning;
	minuteSelect.disabled = sessionRunning;

	const isCompleted = !sessionRunning && remainingSeconds === 0;
	completionMessage.classList.toggle("active", isCompleted);
	completionMessage.classList.toggle("done", isCompleted);
	closeOverlay.classList.toggle("done", isCompleted);
	closeOverlay.innerHTML = isCompleted ? CHECKMARK_SVG : XMARK_SVG;

	const progressValue = totalSeconds ? 1 - remainingSeconds / totalSeconds : 0;
	progressFill.style.width = `${Math.min(100, Math.max(0, progressValue * 100))}%`;
	progress.classList.toggle("active", totalSeconds > 0 && remainingSeconds < totalSeconds);
};

taskInput.addEventListener("keydown", (event) => {
	if (event.key === "Enter") addTask();
});

addTaskButton.addEventListener("click", addTask);
closeOverlay.addEventListener("click", () => {
	if (!sessionRunning) closeSession();
});

minuteSelect.addEventListener("change", (event) => {
	if (activeIndex === null) return;
	const value = Number(event.target.value);
	tasks[activeIndex].minutes = value;
	remainingSeconds = value * 60;
	totalSeconds = remainingSeconds;
	persistTasks();
	renderTasks();
	sendRuntimeMessage({
		type: "open-session",
		activeIndex,
		remainingSeconds,
		totalSeconds,
	});
	updateOverlay();
});

primaryAction.addEventListener("click", () => {
	if (sessionRunning) {
		openFinishDialog();
	} else {
		startTimer();
	}
});

resumeDialog.addEventListener("click", () => {
	closeFinishDialog();
	resumeTimer();
});

completeTask.addEventListener("click", () => finishSession(true));
abandonTask.addEventListener("click", () => finishSession(false));

buildMinuteSelect();
closeOverlay.classList.add("x-icon");
resumeDialog.classList.add("x-icon");
closeOverlay.innerHTML = XMARK_SVG;
resumeDialog.innerHTML = XMARK_SVG;
loadTasks();
renderTasks();
restoreSessionFromBackground();
