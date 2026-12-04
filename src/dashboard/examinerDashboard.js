import { createResult, addProcedureScore, getResult } from "../app/result.js";
import {
  startProcedureTimer,
  procedureCompleted,
  showConfirmDialog,
  notyf,
  withLoadingOverlay,
  syncResult,
  startAssessmentAutosave,
} from "../utilities/utility.js";
import { renderLoginPage } from "./loginPage.js";
import { clearAuthToken, getResultRemote } from "../app/backendApi.js";
import { renderProcedureInfo } from "./procedureAssessmentInfo.js";
import { getActiveAssessmentTime, updateBrowserSession } from "../session/session.js";
import {
  getMaximumProcedureMarks,
  getMaximumQuestionMarks,
  getProcedureMarksEarned,
  formatScore,
} from "../../shared/scoring.js";

export function renderProcedurePage(
  container,
  station,
  student,
  moderator,
  existingResult,
  type,
) {
  let result;

  if (existingResult) {
    result = existingResult;
  } else {
    // Create a fresh procedure attempt when there is no saved result yet.
    result = createResult(student.id, station.id);
    result.procedureTimeRemaining = station.procedureTimer.duration * 60;
  }

  if (station.procedureTimer.enabled) {
    const restoredTime = getActiveAssessmentTime(result, "procedure-assessment");
    if (restoredTime !== null) result.procedureTimeRemaining = restoredTime;
  }

  if (result.procedureTimeRemaining == null) {
    result.procedureTimeRemaining = station.procedureTimer.duration * 60;
  }

  const timerDeadline = station.procedureTimer.enabled
    ? Date.now() + result.procedureTimeRemaining * 1000
    : null;
  updateBrowserSession({
    phase: "procedure-assessment",
    userId: moderator.id,
    role: moderator.role,
    studentId: student.id,
    stationId: station.id,
    type,
    resultId: result.id,
    timerDeadline,
  });

  container.innerHTML = `

        <div class="procedure-page">

            <aside class="procedure-sidebar">
                <button class="logout-btn moderator-logout-btn">

                      <svg xmlns="http://www.w3.org/2000/svg"
                      width="20" height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round">

                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                      <path d="M16 17l5-5-5-5"/>
                      <path d="M21 12H9"/>

                  </svg>

                  <span>Logout</span>

                  <span>${moderator.firstname}</span>

                </button>

                <header class="procedure-header">
                    <div class="moderator-info">
                        <h3>Examiner</h3>
                        <p>${moderator.firstname} ${moderator.surname}</p>
                        <p>${moderator.role}</p>
                    </div>

                    <div class="station-details">
                        <h2>${station.procedureName}</h2>
                        <h2>${station.description}</h2>
                    </div>

                    <div class="student-info">
                        <h3>Student</h3>
                        <p>${student.firstname} ${student.surname}</p>
                        <p>${student.admissionNo}</p>
                    </div>
                </header>

                <footer class="procedure-footer">
                    <div class="answered-count">
                        ${formatScore(calculateProcedureMarks(station, result).marksAwarded)}
                        /
                        ${formatScore(calculateProcedureMarks(station, result).totalMarks)}
                    </div>

                    <div class="procedure-timer">
                        00:00
                    </div>

                    <button class="submit-procedure-btn">
                        Submit Assessment
                    </button>
                </footer>
            </aside>

            <section class="procedure-items">
            </section>

        </div>
    `;

  let stopAutosave = () => {};
  let timer = null;
  let isSubmitting = false;
  const leaveForRevisionConflict = (error) => {
    notyf.error(error.message);
    clearInterval(timer);
    stopAutosave();
    if (error.status === 403) {
      clearAuthToken();
      renderLoginPage(container, station.id, type);
      return;
    }
    renderProcedureInfo(container, station, moderator, type);
  };

  stopAutosave = startAssessmentAutosave(
    result,
    "procedure",
    leaveForRevisionConflict,
  );

  renderProcedureItems(
    container.querySelector(".procedure-items"),
    station,
    result,
    leaveForRevisionConflict,
  );

  const submitAssessment = async () => {
    if (isSubmitting) return;
    isSubmitting = true;
    const previousResult = structuredClone(result);
    const submissionStartedAt = Date.now();
    stopAutosave();

    try {
      await withLoadingOverlay("Submitting and verifying assessment", async () => {
        formulateEachProcedureScore(station, result);
        procedureCompleted(result.id);

        let saveResponse = null;
        let saveError = null;
        try {
          saveResponse = await syncResult(result, "procedure");
        } catch (error) {
          saveError = error;
        }

        if (saveError?.status === 403) throw saveError;

        const remainingWait = Math.max(0, 2000 - (Date.now() - submissionStartedAt));
        if (remainingWait > 0) {
          await new Promise((resolve) => setTimeout(resolve, remainingWait));
        }

        let confirmedResult;
        try {
          const response = await getResultRemote(result.id);
          confirmedResult = response?.result;
        } catch (verificationError) {
          // A successful PATCH response already contains the committed row.
          if (saveResponse?.result?.status?.procedure === "completed") {
            confirmedResult = saveResponse.result;
          } else {
            throw saveError || verificationError;
          }
        }

        if (confirmedResult?.status?.procedure !== "completed") {
          throw saveError || new Error(
            "The server has not confirmed that this procedure assessment is submitted.",
          );
        }

        Object.assign(result, confirmedResult);

        clearInterval(timer);
        notyf.success(
          saveError
            ? "The server confirms this student's procedure assessment is already submitted. You can continue with the next student."
            : "Procedure assessment submitted and verified successfully.",
        );
        renderProcedureInfo(container, station, moderator, type);
      });
    } catch (error) {
      Object.assign(result, previousResult);
      if (error.status === 409 || error.status === 403) {
        leaveForRevisionConflict(error);
        return;
      }

      stopAutosave = startAssessmentAutosave(
        result,
        "procedure",
        leaveForRevisionConflict,
      );
      console.error("Failed to submit procedure assessment:", error);
      notyf.error(
        error instanceof TypeError
          ? "Could not reach the server. Check your connection and try again."
          : error.message || "Failed to submit the procedure assessment.",
      );
    } finally {
      isSubmitting = false;
    }
  };

  timer = runProcedureTimer(
    result,
    station,
    container.querySelector(".procedure-timer"),
    submitAssessment,
  );

  const logoutBtn = container.querySelector(".logout-btn");
  logoutBtn.addEventListener("click", () => {
    showConfirmDialog({
      title: "Logout",
      message: "Are you sure you want to leave the current student assessment?",

      async onConfirm() {
        try {
          await withLoadingOverlay("Saving assessment", async () => {
            await syncResult(result, "procedure");

            clearInterval(timer);
            stopAutosave();

            renderProcedureInfo(container, station, moderator, type);
          });
        } catch (error) {
          if (error.status === 409) {
            leaveForRevisionConflict(error);
          } else {
            console.error(error);
          }
        }
      },
    });
  });

  const submitBtn = container.querySelector(".submit-procedure-btn");
  submitBtn.addEventListener("click", (e) => {
    showConfirmDialog({
      title: "Submit Assessment",

      message: "Confirm to submit and save this assessment.",

      onConfirm: submitAssessment,
    });
  });
}


function calculateProcedureMarks(station, result) {
  return {
    marksAwarded: getProcedureMarksEarned(station, result),
    totalMarks: getMaximumProcedureMarks(station),
  };
}



function renderProcedureItems(container, station, result, onRevisionConflict) {
    container.innerHTML = "";

    let itemNumber = 0;

    station.procedureItems.forEach((item, index) => {

        const scoreOptions = Array.isArray(item.scoreOptions)
            ? item.scoreOptions
            : [];
        const isSubheading = item.kind === "heading" || (
            scoreOptions.length === 2 &&
            scoreOptions.every(option => Number(option) === 0)
        );

        if (!isSubheading) {
          itemNumber++;
        }

        const savedScore = result.procedureScores[item.id];

        const isCompleted = Object.prototype.hasOwnProperty.call(
            result.procedureScores,
            item.id,
        );

        const optionsHtml = isSubheading
            ? ""
            : scoreOptions
                .map((option) => {
                    return `
                        <label>
                            <input
                                type="radio"
                                name="${item.id}"
                                value="${option}"
                                ${Number(savedScore) === Number(option) && isCompleted ? "checked" : ""}
                            >
                            ${formatScore(option)}
                        </label>
                    `;
                })
                .join("");

        container.innerHTML += `
            <div class="procedure-item ${isCompleted ? "completed" : ""} ${isSubheading ? "subheading" : ""}">

                <h3 class="${isSubheading ? "subheading-description" : ""}">
                    ${isSubheading ? "" : `${itemNumber}. `}
                    ${item.description}
                </h3>

                <div class="score-options">
                    ${optionsHtml}
                </div>
            </div>
        `;
    });

  setupProcedureEvents(
    container,
    station,
    result,
    document.querySelector(".answered-count"),
    onRevisionConflict,
  );
}


function setupProcedureEvents(
  container,
  station,
  result,
  scoreDisplay,
  onRevisionConflict,
) {
    const radios = container.querySelectorAll(
        ".procedure-item input[type='radio']"
    );

    radios.forEach((radio) => {
        radio.addEventListener("change", async () => {
            const procedureId = radio.name;

            result.procedureScores[procedureId] = Number(radio.value);

            const card = radio.closest(".procedure-item");
            card?.classList.add("completed");

            const { marksAwarded, totalMarks } =
                calculateProcedureMarks(station, result);

            if (scoreDisplay) {
                scoreDisplay.textContent =
                    `${formatScore(marksAwarded)} / ${formatScore(totalMarks)}`;
            }

            const snapshot = structuredClone(result);

            try {
                await syncResult(snapshot, "procedure");
            } catch (error) {
                if (error.status === 409 || error.status === 403) {
                  onRevisionConflict?.(error);
                  return;
                }
                console.error("Failed to save procedure score:", error);
                notyf.error(
                  error instanceof TypeError
                    ? "Could not reach the server. This score may not be saved."
                    : error.message || "Failed to save the procedure score.",
                );
            }
        });
    });
}


function runProcedureTimer(
  result,
  station,
  timerElement,
  submitAssessment,
) {
  if (station.procedureTimer.enabled) {
    return startProcedureTimer(result, station, timerElement, submitAssessment);
  }
}

function formulateEachProcedureScore(station, result) {
  // Move selected rubric scores from the temporary map into the persisted arrays.
  station.procedureItems.forEach((procedureItem) => {
    const procedureId = procedureItem.id;
    const selectedScore = result.procedureScores[procedureId] ?? 0;
    const possibleMark = Math.max(
      0,
      ...(procedureItem.scoreOptions || []).map((option) => Number(option) || 0),
    );
    addProcedureScore(result.id, procedureId, selectedScore, possibleMark);
  });

  const finalResult = getResult(result.id);
  finalResult.calculateTotal(
    getMaximumProcedureMarks(station),
    getMaximumQuestionMarks(station),
  );
}
