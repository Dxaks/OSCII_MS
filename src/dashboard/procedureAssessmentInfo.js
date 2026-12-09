import { getStudentByAdmissionNo, getAllUsers } from "../app/users.js";
import { showNoticeDialog, showConfirmDialog } from "../utilities/utility.js";
import { createResultAndWait } from "../app/result.js";
import { renderProcedurePage } from "./examinerDashboard.js";
import { renderLoginPage } from "./loginPage.js";
import logo from "../asset/icons/account-circle.svg";
import { clearAuthToken, getStationResults } from "../app/backendApi.js";
import { updateBrowserSession } from "../session/session.js";
import { renderGlobalAssessmentView } from "./globalAssessment.js";

export function renderProcedureInfo(container, station, moderator, type) {
  updateBrowserSession({
    phase: "procedure-info",
    stationId: station.id,
    type,
    userId: moderator.id,
    role: moderator.role,
    studentId: null,
    resultId: null,
    timerDeadline: null,
  });

  // container.innerHTML = `

  //       <div class="procedure-info">

  //           <button class="logout-btn moderator-logout-btn">
  //               Logout
  //           </button>

  //           <div class="moderator-info procedure-info-card">

  //               <h1>
  //                   Examiner: 
  //                   ${moderator.firstname} ${moderator.surname}
  //               </h1>

  //               <p>
  //                   Role:
  //                   ${moderator.role}
  //               </p>

  //           </div>

  //           <div class="station-info procedure-info-card">

  //               <h1>${station.procedureName}</h1>

  //               <p>
  //                  Procedure Description: ${station.description}
  //               </p>

  //               <p>
  //                   Duration:
  //                   ${station.procedureTimer.duration}
  //                   Minutes
  //               </p>

  //           </div>

  //           <div class="student-search-card">

  //               <h2>
  //                   Search Student
  //               </h2>

  //               <div class="search-wrapper">

  //                   <input
  //                   type="text"
  //                   class="student-search-input"
  //                   placeholder="Enter Student ID"
  //                   required
  //                   >

  //                   <button class="search-student-btn">

  //                   Search

  //                   </button>

  //               </div>

                
  //           </div>

  //       </div>
  //   `;




container.innerHTML = `
    <div class="assessment-layout">

        <!-- SIDEBAR -->
       
      <aside class="assessment-sidebar">

          <div class="sidebar-brand">
              <h2>CAOSCE</h2>
          </div>

          <nav class="sidebar-navigation">

              <!-- PROCEDURE -->
              <button class="sidebar-link active"
                      data-view="procedure">

                  <svg xmlns="http://www.w3.org/2000/svg"
                      width="20" height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round">

                      <rect x="8" y="2" width="8" height="4" rx="1"/>
                      <path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"/>
                      <path d="M12 11h4"/>
                      <path d="M12 16h4"/>
                      <path d="M8 11h.01"/>
                      <path d="M8 16h.01"/>

                  </svg>

                  <span>Procedure</span>

              </button>


              <!-- RESEARCH -->
              <button class="sidebar-link"
                      data-view="research">

                  <svg xmlns="http://www.w3.org/2000/svg"
                      width="20" height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round">

                      <path d="M12 7v14"/>
                      <path d="M3 18V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v13"/>
                      <path d="M3 18a3 3 0 0 1 3-3h15"/>
                      <path d="M3 18a3 3 0 0 0 3 3h15"/>

                  </svg>

                  <span>Research</span>

              </button>


              <!-- VIVA -->
              <button class="sidebar-link"
                      data-view="viva">

                  <svg xmlns="http://www.w3.org/2000/svg"
                      width="20" height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round">

                      <path d="M4 4h16v12H4z"/>
                      <path d="M8 20h8"/>
                      <path d="M12 16v4"/>
                      <path d="M8 8h8"/>
                      <path d="M8 12h5"/>

                  </svg>

                  <span>Viva</span>

              </button>


              <!-- CANDIDATES -->
              <button class="sidebar-link"
                      data-view="candidates">

                  <svg xmlns="http://www.w3.org/2000/svg"
                      width="20" height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round">

                      <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                      <circle cx="10" cy="7" r="4"/>
                      <path d="M20 8v6"/>
                      <path d="M23 11h-6"/>

                  </svg>

                  <span>Candidates</span>

              </button>

          </nav>


          <!-- SIDEBAR FOOTER -->
          <div class="sidebar-footer">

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

          </div>

      </aside>


        <!-- MAIN CONTENT -->
        <main class="assessment-main">

            <div class="assessment-heading">
                <h1>Procedures</h1>
            </div>

            <div class="procedure-info">

                <!-- EXAMINER INFORMATION -->
              <div class="moderator-info procedure-info-card">

                  <h1>
                      <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="24"
                          height="24"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                      >
                          <circle cx="12" cy="12" r="10"/>
                          <path d="M12 8v4"/>
                          <path d="M12 16h.01"/>
                      </svg>

                      ${station.description}
                  </h1>

                  <p>
                      You have been assigned this procedure
                  </p>

              </div>


                <!-- STUDENT SEARCH -->

                <div class="student-search-card">

                    <div class="search-wrapper">

                        <input
                            type="text"
                            class="student-search-input"
                            placeholder="Examination Number *"
                            aria-label="Examination Number"
                            required
                        >

                        <small class="search-helper-text">
                            Assess a candidate
                        </small>

                        <button class="search-student-btn">

                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="18"
                                height="18"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                            >
                                <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                                <circle cx="10" cy="7" r="4"/>
                                <path d="M20 8v6"/>
                                <path d="M23 11h-6"/>
                            </svg>

                            <span>ASSESS CANDIDATE</span>

                        </button>

                    </div>

                </div>


            </div>

        </main>

    </div>
`;

  setupProcedureInfoEvents(container, station, moderator, type);

  container.querySelector(".sidebar-navigation").addEventListener("click", (event) => {
    const button = event.target.closest(".sidebar-link");
    const view = button?.dataset.view;
    if (!button) return;

    if (view === "candidates") {
      showProcedureCandidates(container, station);
      return;
    }
    if (!["procedure", "viva", "research"].includes(view)) return;

    container.querySelectorAll(".sidebar-link").forEach((link) => {
      link.classList.toggle("active", link === button);
    });

    if (view === "procedure") {
      renderProcedureInfo(container, station, moderator, type);
      return;
    }

    renderGlobalAssessmentView(
      container.querySelector(".assessment-main"),
      view,
    );
  });

  const logout = container.querySelector(".logout-btn");
  logout.addEventListener("click", () => {
    showConfirmDialog({
      title: "Logout",
      message: "Are you sure you want to logout?",

      onConfirm() {
        clearAuthToken();
        renderLoginPage(container, station.id, type);
      },
    });
  });
}

async function showProcedureCandidates(container, station) {
  const existing = container.querySelector(".candidates-modal-overlay");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay candidates-modal-overlay";
  overlay.innerHTML = `
    <section class="candidates-modal" role="dialog" aria-modal="true" aria-labelledby="candidates-modal-title">
      <header class="candidates-modal-header">
        <div>
          <h2 id="candidates-modal-title">Graded Candidates</h2>
          <p>${station.procedureName || station.name || "Procedure station"}</p>
        </div>
        <button class="close-modal-btn candidates-modal-close" type="button" aria-label="Close">&times;</button>
      </header>
      <div class="candidates-table-wrap"><p class="candidates-loading">Loading graded candidates…</p></div>
    </section>
  `;
  container.append(overlay);

  const close = () => overlay.remove();
  overlay.querySelector(".candidates-modal-close").addEventListener("click", close);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close();
  });
  const onKeydown = (event) => {
    if (event.key === "Escape" && overlay.isConnected) {
      close();
      document.removeEventListener("keydown", onKeydown);
    }
  };
  document.addEventListener("keydown", onKeydown);

  try {
    const { results = [] } = await getStationResults(station.id);
    if (!overlay.isConnected) return;
    const graded = results.filter((result) => result.status?.procedure === "completed");
    const studentsById = new Map(getAllUsers().map((user) => [user.id, user]));
    const rows = graded
      .map((result) => ({ result, student: studentsById.get(result.studentId) }))
      .filter(({ student }) => student?.role === "student")
      .sort((a, b) => String(a.student.admissionNo || "").localeCompare(String(b.student.admissionNo || "")));

    const tableWrap = overlay.querySelector(".candidates-table-wrap");
    if (!rows.length) {
      tableWrap.innerHTML = '<p class="candidates-empty">No students have been graded on this procedure station yet.</p>';
      return;
    }

    tableWrap.innerHTML = `
      <table class="candidates-table">
        <thead><tr><th>S/N</th><th>Name</th><th>Admission No.</th><th>Station Status</th></tr></thead>
        <tbody>${rows.map(({ student }) => `
          <tr>
            <td></td>
            <td>${escapeHtml(`${student.firstname || ""} ${student.surname || ""}`.trim())}</td>
            <td>${escapeHtml(student.admissionNo || "—")}</td>
            <td><span class="candidate-graded-status">Graded</span></td>
          </tr>`).join("")}</tbody>
      </table>`;
    tableWrap.querySelectorAll("tbody tr").forEach((row, index) => {
      row.firstElementChild.textContent = String(index + 1);
    });
  } catch (error) {
    const tableWrap = overlay.querySelector(".candidates-table-wrap");
    if (tableWrap) tableWrap.innerHTML = `<p class="candidates-error">${escapeHtml(error.message || "Could not load graded candidates. Please try again.")}</p>`;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function setupProcedureInfoEvents(container, station, moderator, type) {
  const searchBtn = container.querySelector(".search-student-btn");

  searchBtn.addEventListener("click", () => {
    const admissionNo = container
      .querySelector(".student-search-input")
      .value.trim();

    const student = getStudentByAdmissionNo(admissionNo);

    if (!student) {
      showNoticeDialog({
        title: "Student Not Found",
        message: "No student was found with that admission number.",
      });

      return;
    }

    if (!station.procedureItems.length) {
      showNoticeDialog({
        title: "Assessment Unavailable",
        message:
          "There are currently no checklist item available for this assessment.",
      });

      return;
    }

    // Confirm the student before opening the live procedure scoring screen.
    showConfirmDialog({
      title: "Confirm Student",
      message: `
                <div class="student-preview">
                    <div class="student-image">
                        ${
                          student.image
                            ? `<img src="${student.image}">`
                            : `<img src="${logo}">`
                        }
                    </div>
                    <p>
                        <strong>Name:</strong>
                        ${student.firstname}
                        ${student.surname}
                    </p>
                    <p>
                        <strong>Admission No:</strong>
                        ${student.admissionNo}
                    </p>
                    <p>
                        Is this the correct student?
                    </p>
                </div>
            `,

      async onConfirm() {
        try {
          // Reload from PostgreSQL on every entry. Another moderator or browser
          // may have changed this result since this computer was hydrated.
          const existingResult = await createResultAndWait(student.id, station.id);

          if (existingResult.status.procedure === "completed") {
            showNoticeDialog({
              title: "Assessment Completed",
              message:
                "You have already completed the checklist for this student.",
            });
            return;
          }

          updateBrowserSession({
            phase: "procedure-assessment",
            stationId: station.id,
            type,
            userId: moderator.id,
            role: moderator.role,
            studentId: student.id,
            resultId: existingResult.id,
            timerDeadline: null,
          });
          renderProcedurePage(
            container,
            station,
            student,
            moderator,
            existingResult,
            type,
          );
        } catch (error) {
          console.error("Failed to prepare procedure assessment:", error);
          showNoticeDialog({
            title: error.status === 403 ? "Procedure Assignment Required" : "Unable to Start Assessment",
            message: error.message || "The assessment result could not be loaded or saved. Please check your connection and try again.",
          });
        }
      },
    });
  });
}
