import { getResult } from "../app/result.js";
import { Notyf } from "notyf";
import "notyf/notyf.min.css";
import { addResultToLocalStorage } from "../app/localStorage.js";
import { updateResultRemote } from "../app/backendApi.js";

let loadingOverlay = null;

export const notyf = new Notyf({
  duration: 5000,
  position: {
    x: "center",
    y: "top",
  },
  types: [
    {
      type: "warning",
      background: "orange",
      icon: {
        className: "material-icons",
        tagName: "i",
        text: "warning",
      },
    },
    {
      type: "error",
      background: "indianred",
      duration: 12000,
      dismissible: true,
    },
  ],
});

export function formatStr(str) {
  return str.trim().toLocaleLowerCase();
}

export function showLoadingOverlay(message = "Loading application") {
  if (loadingOverlay) {
    const messageNode = loadingOverlay.querySelector(".loading-overlay-text");
    loadingOverlay.querySelector(".loading-card").setAttribute("aria-label", message);
    messageNode.textContent = message;
    return loadingOverlay;
  }

  loadingOverlay = document.createElement("div");
  loadingOverlay.className = "loading-overlay";
  loadingOverlay.innerHTML = `
    <div class="loading-card" role="status" aria-live="polite">
      <div class="loading-spinner" aria-hidden="true"></div>
      <p class="loading-overlay-text">${message}</p>
    </div>
  `;

  loadingOverlay.querySelector(".loading-card").setAttribute("aria-label", message);
  document.body.appendChild(loadingOverlay);
  document.body.setAttribute("aria-busy", "true");

  return loadingOverlay;
}

export function hideLoadingOverlay() {
  if (!loadingOverlay) {
    document.body.removeAttribute("aria-busy");
    return;
  }

  loadingOverlay.remove();
  loadingOverlay = null;
  document.body.removeAttribute("aria-busy");
}

export async function withLoadingOverlay(message, action) {
  showLoadingOverlay(message);

  try {
    return await action();
  } finally {
    hideLoadingOverlay();
  }
}

export function showSubmitDialog({
  totalQuestions,
  answeredQuestions,
  unansweredQuestions,
  onConfirm,
}) {
  const dialog = document.createElement("dialog");

  dialog.classList.add("submit-dialog");

  dialog.innerHTML = `

        <div class="submit-dialog-content">

            <h2>
                Submit Assessment
            </h2>

            <p>
                Total Questions:
                ${totalQuestions}
            </p>

            <p>
                Answered:
                ${answeredQuestions}
            </p>

            <p>
                Unanswered:
                ${unansweredQuestions.length}
            </p>

            <p>
                Are you sure you want
                to submit this assessment?
            </p>

            <div class="dialog-actions">

                <button
                class="cancel-dialog-btn">

                    Cancel

                </button>

                <button
                class="submit-dialog-btn">

                    Submit

                </button>

            </div>

        </div>

    `;

  document.body.appendChild(dialog);

  dialog.showModal();

  dialog.querySelector(".cancel-dialog-btn").addEventListener("click", () => {
    dialog.close();
    dialog.remove();
  });

  dialog.querySelector(".submit-dialog-btn").addEventListener("click", () => {
    dialog.close();
    dialog.remove();

    onConfirm?.();
  });
}

export function showConfirmDialog({ title, message, onConfirm }) {
  const dialog = document.createElement("dialog");

  dialog.innerHTML = `

        <div class="confirm-dialog">

            <h2>${title}</h2>

            <p>${message}</p>

            <div class="dialog-actions">

                <button
                    class="cancel-btn">

                    Cancel

                </button>

                <button
                    class="confirm-btn">

                    Confirm

                </button>

            </div>

        </div>

    `;

  document.body.appendChild(dialog);

  dialog.showModal();

  dialog.querySelector(".cancel-btn").addEventListener("click", () => {
    dialog.close();
    dialog.remove();
  });

  dialog.querySelector(".confirm-btn").addEventListener("click", () => {
    dialog.close();
    dialog.remove();

    onConfirm?.();
  });
}

export function showNoticeDialog({ title, message }) {
  const dialog = document.createElement("dialog");

  dialog.innerHTML = `

        <div class="notice-dialog">

            <div class="dialog-icon">
                ℹ️
            </div>

            <h2>
                ${title}
            </h2>

            <p>
                ${message}
            </p>

            <button
                class="notice-btn">

                OK

            </button>

        </div>

    `;

  document.body.appendChild(dialog);

  dialog.showModal();

  dialog.querySelector(".notice-btn").addEventListener("click", () => {
    dialog.close();
    dialog.remove();
  });
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);

  const remainingSeconds = seconds % 60;

  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

export function startQuestionTimer(result, station, timerElement, onTimeUp) {
  let timeRemaining = result.timeRemaining;

  timerElement.textContent = formatTime(timeRemaining);

  if (timeRemaining <= 0) {
    queueMicrotask(() => onTimeUp?.());
    return null;
  }

  // The timer state lives on the result so it can survive rerenders and refreshes.
  const timerId = setInterval(() => {
    timeRemaining--;

    result.timeRemaining = timeRemaining;

    timerElement.textContent = formatTime(timeRemaining);

    if (timeRemaining === 0) {
      clearInterval(timerId);

      onTimeUp?.();
    }
  }, 1000);

  return timerId;
}

export function questionCompleted(resultId) {
  const result = getResult(resultId);

  if (!result) return false;

  result.status.question = "completed";

  return true;
}

export function procedureCompleted(resultId) {
  const result = getResult(resultId);

  if (!result) return false;

  result.status.procedure = "completed";

  return true;
}

export function startProcedureTimer(result, station, timerElement, onTimeUp) {
  let timeRemaining = result.procedureTimeRemaining;

  timerElement.textContent = formatTime(timeRemaining);

  if (timeRemaining <= 0) {
    queueMicrotask(() => onTimeUp?.());
    return null;
  }

  // Procedure timing uses the same persistence strategy as the question flow.
  const timerId = setInterval(() => {
    timeRemaining--;

    result.procedureTimeRemaining = timeRemaining;

    timerElement.textContent = formatTime(timeRemaining);

    if (timeRemaining === 0) {
      clearInterval(timerId);

      onTimeUp?.();
    }
  }, 1000);

  return timerId;
}


const resultSaveQueues = new Map();
const resultRevisions = new Map();
const resultRevisionConflicts = new Set();

function getResultPhaseKey(resultId, phase) {
  return `${resultId}:${phase}`;
}

function makeRevisionConflictError() {
  const error = new Error(
    "This assessment changed in another session. Reopen it to load the latest saved progress.",
  );
  error.status = 409;
  return error;
}

export function startAssessmentAutosave(result, phase, onRevisionConflict) {
  const save = () => {
    if (resultRevisionConflicts.has(getResultPhaseKey(result.id, phase))) return;

    void syncResult(structuredClone(result), phase).catch((error) => {
      if (error.status === 409 || error.status === 403) {
        onRevisionConflict?.(error);
        if (!onRevisionConflict) notyf.error(error.message);
      } else {
        console.error("Failed to autosave assessment progress:", error);
      }
    });
  };

  const intervalId = setInterval(save, 10000);
  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") save();
  };

  document.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    clearInterval(intervalId);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

export function syncResult(result, phase) {
  if (phase !== "procedure" && phase !== "question") {
    return Promise.reject(new Error("An assessment phase is required to save progress."));
  }

  const resultId = result.id;
  const phaseKey = getResultPhaseKey(resultId, phase);
  const revisionField = phase === "procedure" ? "procedureRevision" : "questionRevision";

  if (!resultRevisions.has(phaseKey)) {
    resultRevisions.set(phaseKey, Number(result[revisionField]) || 0);
  }

  if (resultRevisionConflicts.has(phaseKey)) {
    const incomingRevision = Number(result[revisionField]) || 0;
    if (incomingRevision > resultRevisions.get(phaseKey)) {
      resultRevisions.set(phaseKey, incomingRevision);
      resultRevisionConflicts.delete(phaseKey);
    } else {
      return Promise.reject(makeRevisionConflictError());
    }
  }

  const previousSave = resultSaveQueues.get(phaseKey) ?? Promise.resolve();
  const currentSave = previousSave
    .catch(() => {
      // Keep later saves running after a prior request failure.
    })
    .then(async () => {
      if (resultRevisionConflicts.has(phaseKey)) {
        throw makeRevisionConflictError();
      }

      const payload = {
        ...result,
        assessmentPhase: phase,
        revision: resultRevisions.get(phaseKey),
      };

      try {
        const response = await updateResultRemote(resultId, payload);
        const nextRevision = Number(response?.result?.[revisionField]);
        if (Number.isInteger(nextRevision)) {
          resultRevisions.set(phaseKey, nextRevision);
        }
        return response;
      } catch (error) {
        if (error.status === 409) {
          resultRevisionConflicts.add(phaseKey);
        }
        throw error;
      }
    });

  resultSaveQueues.set(phaseKey, currentSave);

  return currentSave.finally(() => {
    if (resultSaveQueues.get(phaseKey) === currentSave) {
      resultSaveQueues.delete(phaseKey);
    }
  });
}


export function checkIfStationHasActiveTimers(questionTimerDuration, procedureTimerDuration) {

  if (!questionTimerDuration || !procedureTimerDuration) {
    return false
  }
  
  return true;
}
