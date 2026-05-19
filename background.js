const STATE_KEY = "studytime_timer_state_v1";
const TIMER_ALARM_NAME = "studytime-session-complete";

const runtimeApi = typeof browser !== "undefined" ? browser : chrome;

const defaultState = {
	activeIndex: null,
	sessionOpen: false,
	running: false,
	startTimestamp: null,
	durationSeconds: 0,
	remainingSeconds: 0,
};

const getState = async () => {
	const stored = await runtimeApi.storage.local.get(STATE_KEY);
	return { ...defaultState, ...(stored[STATE_KEY] || {}) };
};

const saveState = (state) => runtimeApi.storage.local.set({ [STATE_KEY]: state });

const computeRemaining = (state) => {
	if (!state.running || !state.startTimestamp) {
		return Math.max(0, state.remainingSeconds || 0);
	}
	const elapsedSeconds = Math.floor((Date.now() - state.startTimestamp) / 1000);
	return Math.max(0, (state.durationSeconds || 0) - elapsedSeconds);
};

const playCompletionSound = () => {
	try {
		const audio = new Audio("completed.mp3");
		audio.volume = 0.8;
		void audio.play();
	} catch (error) {
		// Ignore audio errors (e.g., autoplay restrictions)
	}
};

const scheduleAlarm = (seconds) => {
	runtimeApi.alarms.clear(TIMER_ALARM_NAME, () => {
		if (seconds > 0) {
			runtimeApi.alarms.create(TIMER_ALARM_NAME, { when: Date.now() + seconds * 1000 });
		}
	});
};

const clearAlarm = () => runtimeApi.alarms.clear(TIMER_ALARM_NAME);

const initAlarmFromState = async () => {
	const state = await getState();
	if (!state.running) return;
	const remaining = computeRemaining(state);
	if (remaining <= 0) return;
	scheduleAlarm(remaining);
};

runtimeApi.alarms.onAlarm.addListener(async (alarm) => {
	if (!alarm || alarm.name !== TIMER_ALARM_NAME) return;
	const state = await getState();
	if (!state.running) return;
	const next = {
		...state,
		running: false,
		startTimestamp: null,
		remainingSeconds: 0,
		durationSeconds: 0,
	};
	await saveState(next);
	playCompletionSound();
});

runtimeApi.runtime.onMessage.addListener((message) => {
	if (!message || !message.type) return false;

	if (message.type === "get-state") {
		return getState().then((state) => ({
			...state,
			remainingSeconds: computeRemaining(state),
		}));
	}

	if (message.type === "open-session") {
		return getState().then((state) => {
			const next = {
				...state,
				activeIndex: message.activeIndex,
				sessionOpen: true,
				running: false,
				startTimestamp: null,
				durationSeconds: message.totalSeconds || state.durationSeconds,
				remainingSeconds: message.remainingSeconds || 0,
			};
			return saveState(next).then(() => next);
		});
	}

	if (message.type === "start-session") {
		const now = Date.now();
		return getState().then((state) => {
			const next = {
				...state,
				activeIndex: message.activeIndex,
				sessionOpen: true,
				running: true,
				startTimestamp: now,
				durationSeconds: message.durationSeconds || state.durationSeconds,
				remainingSeconds: message.durationSeconds || state.remainingSeconds,
			};
			scheduleAlarm(next.durationSeconds || 0);
			return saveState(next).then(() => next);
		});
	}

	if (message.type === "complete-session") {
		return getState().then((state) => {
			const next = {
				...state,
				running: false,
				startTimestamp: null,
				remainingSeconds: 0,
				durationSeconds: 0,
			};
			clearAlarm();
			return saveState(next).then(() => next);
		});
	}

	if (message.type === "close-session") {
		return getState().then(() => {
			const next = { ...defaultState };
			clearAlarm();
			return saveState(next).then(() => next);
		});
	}

	return false;
});

initAlarmFromState();
