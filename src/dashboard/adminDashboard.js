import {
  importProcedureItems,
  importQuestions,
  importUsers,
} from "../app/csvImporter.js";
import { getStationResults } from "../app/result.js";
import {
  createStation,
  getAllStations,
  getStationById,
  addProcedureToStation,
  addQuestionToStation,
  setProcedureTimerDuration,
  toggleProcedureTimer,
  setQuestionTimerDuration,
  toggleQuestionTimer,
  updateProcedureItem,
  deleteProcedureItem,
  updateQuestionItem,
  deleteQuestionItem,
  deleteStation,
  updateStationExaminerAssignments,
} from "../app/stationManager.js";
import {
  createUser,
  getUserById,
  getAllUsers,
  updateUser,
  deleteUser,
} from "../app/users.js";
import { addUserToLocalStorage, saveStationToLocalStorage } from "../app/localStorage.js";
import {
  notyf,
  showConfirmDialog,
  withLoadingOverlay,
  updateResult,
  checkIfStationHasActiveTimers,
  showNoticeDialog,
} from "../utilities/utility.js";
import { renderHomePage } from "./homePage.js";
import {
  formatScore,
  getProcedureScoreOptions,
  getStationScoreMetrics,
} from "../../shared/scoring.js";
import {
  apiRequest,
  clearAuthToken,
  createUserRemote,
  createStationRemote,
  createQuestionRemote,
  createProcedureItemRemote,
  updateStationRemote,
  getGlobalAssessments,
  updateGlobalAssessmentConfig,
} from "../app/backendApi.js";

export function renderAdminDashboard(container) {
  container.innerHTML = `
    <section class="admin-workspace">
      <aside class="admin-sidebar">
        <div class="admin-sidebar-brand">CAOSCE <small>Administration</small></div>
        <nav class="admin-menu" aria-label="Admin navigation">
          <button data-admin-action="overview" class="active">Overview</button>
          <span class="admin-nav-label">MANAGEMENT</span>
          <button data-admin-action="view-stations">Stations</button>
          <button data-admin-action="users">Users</button>
          <button data-admin-action="examiners-configuration">Examiner Assignments</button>
          <span class="admin-nav-label">ASSESSMENTS</span>
          <button data-admin-action="global-assessment-configuration">Viva &amp; Research</button>
          <button data-admin-action="submission-monitor">Submission Monitor</button>
          <button data-admin-action="combined-results">Combined Results</button>
        </nav>
        <div class="admin-sidebar-bottom">
          <button data-admin-action="create-station">+ Create Station</button>
          <button data-admin-action="add-user">+ Add User</button>
          <button class="admin-back-home" data-admin-action="back-to-home">← Home</button>
        </div>
      </aside>
      <main class="admin-main">
        <header class="admin-topbar"><div><span>Administration</span><h1>Admin Dashboard</h1></div></header>
        <div id="admin-content"></div>
      </main>
    </section>
  `;

  setupAdminEvents(container);
}

// second level
function setupAdminEvents(container) {
  const backBtn = container.querySelector(".admin-back-home");
  backBtn.addEventListener("click", () => {
    clearAuthToken();
    renderHomePage(container);
  });

  const adminMenu = container.querySelector(".admin-menu");
  const adminSidebar = container.querySelector(".admin-sidebar");
  const adminContent = container.querySelector("#admin-content");
  renderAdminOverview(adminContent);

  adminSidebar.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;

    const page = btn.dataset.adminAction;
    if (!page) return;
    if (page !== "create-station" && page !== "add-user" && page !== "back-to-home") {
      adminMenu.querySelectorAll("button").forEach((item) => item.classList.toggle("active", item.dataset.adminAction === page));
    }

    if (page === "overview") renderAdminOverview(adminContent);

    if (page === "create-station") {
      showCreateStationModal();
    }

    if (page === "view-stations") {
      renderViewStations(adminContent);
    }

    if (page === "users") {
      renderUsers(container);
    }

    if (page === "add-user") {
      showAddUserModal();
    }

    if (page === "examiners-configuration") {
      renderExaminersConfiguration(adminContent);
    }

    if (page === "global-assessment-configuration") {
      renderGlobalAssessmentConfiguration(adminContent);
    }

  if (page === "submission-monitor") {
      renderSubmissionMonitor(adminContent);
    }

    if (page === "combined-results") {
      renderCombinedResults(adminContent);
    }

  });
}

function renderAdminOverview(container) {
  const stations = Object.values(getAllStations());
  const users = getAllUsers();
  const students = users.filter((user) => user.role === "student").length;
  const moderators = users.filter((user) => user.role === "moderator").length;
  container.innerHTML = `
    <section class="admin-overview">
      <div class="admin-welcome"><div><h2>Welcome to your workspace</h2><p>Manage exam stations, users, and assessment progress.</p></div></div>
      <div class="admin-stat-grid">
        <article><span>Stations</span><strong>${stations.length}</strong></article>
        <article><span>Students</span><strong>${students}</strong></article>
        <article><span>Moderators</span><strong>${moderators}</strong></article>
      </div>
      <h2 class="admin-section-title">Quick access</h2>
      <div class="admin-quick-grid">
        <button data-admin-action="view-stations"><strong>Stations</strong><span>Manage stations and assessment content</span></button>
        <button data-admin-action="users"><strong>Users</strong><span>View and manage users accounts</span></button>
        <button data-admin-action="submission-monitor"><strong>Submission Monitor</strong><span>Track station assessment completion</span></button>
        <button data-admin-action="combined-results"><strong>Combined Results</strong><span>Review student performance across stations</span></button>
      </div>
    </section>`;
  container.querySelectorAll("[data-admin-action]").forEach((button) => button.addEventListener("click", () => {
    const navButton = document.querySelector(`.admin-menu [data-admin-action="${button.dataset.adminAction}"]`);
    navButton?.click();
  }));
}

async function renderGlobalAssessmentConfiguration(container) {
  container.replaceChildren();
  const section = document.createElement("section");
  section.className = "admin-page global-assessment-configuration";
  const heading = document.createElement("h2");
  heading.textContent = "Viva & Research Configuration";
  const intro = document.createElement("p");
  intro.textContent = "Enable each student-level assessment and set its maximum whole-number mark. Settings lock after its first result is saved.";
  const state = document.createElement("p");
  state.className = "global-assessment-config-state";
  state.textContent = "Loading configuration…";
  const configList = document.createElement("div");
  configList.className = "global-assessment-config-list";
  section.append(heading, intro, state, configList);
  container.appendChild(section);

  try {
    const { configs = [] } = await getGlobalAssessments();
    if (!section.isConnected) return;
    state.textContent = "";

    ["viva", "research"].forEach((assessmentType) => {
      const config = configs.find((item) => item.assessmentType === assessmentType) || {
        assessmentType,
        enabled: false,
        maximumMark: 10,
        locked: false,
      };
      const form = document.createElement("form");
      form.className = "global-assessment-config-form";
      const title = document.createElement("h3");
      title.textContent = assessmentType === "viva" ? "Viva" : "Research";
      const enabledLabel = document.createElement("label");
      const enabledInput = document.createElement("input");
      enabledInput.type = "checkbox";
      enabledInput.name = "enabled";
      enabledInput.checked = config.enabled;
      enabledInput.disabled = config.locked;
      enabledLabel.append(enabledInput, document.createTextNode(" Enabled"));

      const markLabel = document.createElement("label");
      markLabel.textContent = "Maximum mark (whole number)";
      const markInput = document.createElement("input");
      markInput.type = "number";
      markInput.name = "maximumMark";
      markInput.min = "1";
      markInput.step = "1";
      markInput.required = true;
      markInput.value = String(config.maximumMark);
      markInput.disabled = config.locked;
      markLabel.appendChild(markInput);

      const saveButton = document.createElement("button");
      saveButton.type = "submit";
      saveButton.className = "primary-btn";
      saveButton.textContent = "Save Settings";
      saveButton.disabled = config.locked;
      form.append(title, enabledLabel, markLabel, saveButton);

      if (config.locked) {
        const lockedMessage = document.createElement("p");
        lockedMessage.textContent = "Locked: a result has already been recorded.";
        form.appendChild(lockedMessage);
      }

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        saveButton.disabled = true;
        state.textContent = `Saving ${assessmentType} settings…`;
        try {
          await updateGlobalAssessmentConfig(assessmentType, {
            enabled: enabledInput.checked,
            maximumMark: Number(markInput.value),
          });
          notyf.success(`${assessmentType === "viva" ? "Viva" : "Research"} settings saved.`);
          await renderGlobalAssessmentConfiguration(container);
        } catch (error) {
          notyf.error(error.message || "Failed to save assessment settings.");
          saveButton.disabled = config.locked;
          state.textContent = "Settings were not changed.";
          if (error.status === 409) {
            await renderGlobalAssessmentConfiguration(container);
          }
        }
      });
      configList.appendChild(form);
    });
  } catch (error) {
    state.textContent = error.message || "Could not load assessment configuration.";
  }
}

function renderExaminersConfiguration(container) {
  container.replaceChildren();

  const section = document.createElement("section");
  section.className = "admin-page examiners-configuration";

  const title = document.createElement("h2");
  title.textContent = "Examiners Configuration";
  section.appendChild(title);

  const description = document.createElement("p");
  description.textContent = "Link moderators to the procedure stations they are assigned to assess.";
  section.appendChild(description);

  const stationList = document.createElement("div");
  stationList.className = "examiner-procedure-list";
  const stations = Object.values(getAllStations());

  if (stations.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.textContent = "Create a station before assigning examiners.";
    stationList.appendChild(emptyState);
  }

  stations.forEach((station) => {
    const card = document.createElement("article");
    card.className = "station-card examiner-procedure-card";

    const procedureName = document.createElement("h3");
    procedureName.textContent = station.procedureName;
    card.appendChild(procedureName);

    const assignedIds = Array.isArray(station.assignedExaminerIds)
      ? station.assignedExaminerIds
      : [];
    const assignedNames = assignedIds.map((id) => {
      const moderator = getUserById(id);
      return moderator
        ? `${moderator.firstname} ${moderator.surname}`.trim()
        : "Unknown moderator";
    });
    const assignedSummary = document.createElement("p");
    assignedSummary.textContent = assignedNames.length
      ? `Linked examiners: ${assignedNames.join(", ")}`
      : "No examiners linked";
    card.appendChild(assignedSummary);

    const linkButton = document.createElement("button");
    linkButton.type = "button";
    linkButton.className = "link-examiners-btn primary-btn";
    linkButton.dataset.stationId = station.id;
    linkButton.textContent = "Link Examiner(s)";
    card.appendChild(linkButton);

    stationList.appendChild(card);
  });

  stationList.addEventListener("click", (event) => {
    const button = event.target.closest(".link-examiners-btn");
    if (!button) return;
    renderExaminerAssignmentEditor(container, button.dataset.stationId);
  });

  section.appendChild(stationList);
  container.appendChild(section);
}

function renderExaminerAssignmentEditor(container, stationId) {
  const station = getStationById(stationId);
  if (!station) {
    notyf.error("Procedure station not found. Refresh and try again.");
    renderExaminersConfiguration(container);
    return;
  }

  container.replaceChildren();

  const section = document.createElement("section");
  section.className = "admin-page examiner-assignment-editor";

  const backButton = document.createElement("button");
  backButton.type = "button";
  backButton.className = "back-btn back-to-examiner-procedures";
  backButton.textContent = "← Procedures";
  backButton.addEventListener("click", () => renderExaminersConfiguration(container));
  section.appendChild(backButton);

  const title = document.createElement("h2");
  title.textContent = `Link Examiner to ${station.procedureName}`;
  section.appendChild(title);

  const moderators = getAllUsers().filter((user) => user.role === "moderator");
  const form = document.createElement("form");
  form.className = "examiner-assignment-form";

  if (moderators.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.textContent = "There are no moderator accounts to link. Add a moderator first.";
    form.appendChild(emptyState);
  }

  const selectedIds = new Set(station.assignedExaminerIds || []);
  moderators.forEach((moderator) => {
    const label = document.createElement("label");
    label.className = "examiner-assignment-option";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "examinerIds";
    checkbox.value = moderator.id;
    checkbox.checked = selectedIds.has(moderator.id);
    label.appendChild(checkbox);

    const name = document.createElement("span");
    name.textContent = `${moderator.firstname} ${moderator.surname} (${moderator.username})`;
    label.appendChild(name);
    form.appendChild(label);
  });

  const saveButton = document.createElement("button");
  saveButton.type = "submit";
  saveButton.className = "primary-btn";
  saveButton.textContent = "Save Examiner Links";
  form.appendChild(saveButton);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const examinerIds = [...form.querySelectorAll("input[name='examinerIds']:checked")]
      .map((checkbox) => checkbox.value);

    await withLoadingOverlay("Saving examiner assignments", async () => {
      const saved = await updateStationExaminerAssignments(stationId, examinerIds);
      if (!saved) throw new Error("Procedure station not found.");
    }).then(() => {
      notyf.success("Examiner assignments saved.");
      renderExaminersConfiguration(container);
    }).catch((error) => {
      notyf.error(error.message || "Failed to save examiner assignments.");
    });
  });

  section.appendChild(form);
  container.appendChild(section);
}

// view stations screen
function renderViewStations(container) {
  container.innerHTML = "";

  const section = document.createElement("section");
  section.className = "admin-page";

  const allStations = document.createElement("h2");
  allStations.textContent = "All Stations";
  section.appendChild(allStations);

  const stationList = document.createElement("div");
  stationList.className = "station-list";

  const stations = Object.values(getAllStations());

  stations.forEach((station) => {
    const article = document.createElement("article");
    article.className = "station-card";

    const stationHeader = document.createElement("div");
    stationHeader.className = "station-card-header";
    article.appendChild(stationHeader);

    const stationTitle = document.createElement("h3");
    stationTitle.className = "station-card-header";
    stationTitle.textContent = `${station.name}`;
    stationHeader.appendChild(stationTitle);

    const editBtn = document.createElement("button");
    editBtn.className = "station-card-edit-btn";
    editBtn.textContent = "delete";
    stationHeader.appendChild(editBtn);

    const stationDescription = document.createElement("p");
    stationDescription.className = "station-description";
    stationDescription.textContent = `${station.description}`;
    article.appendChild(stationDescription);

    const enterStationBtn = document.createElement("button");
    enterStationBtn.className = "enter-station-btn";
    enterStationBtn.textContent = "Enter Station";
    enterStationBtn.dataset.station = station.id;
    article.appendChild(enterStationBtn);

    enterStationBtn.addEventListener("click", () => {
      const content = document.querySelector("#content");
      renderStationPage(content, station.id);
    });

    showStationDeleteDialog(container, article, station);

    stationList.appendChild(article);
  });

  section.appendChild(stationList);
  container.appendChild(section);
}

// html modal

function openModal(title, formHtml) {
  // Reuse one modal shell for station, user, and assessment item forms.
  const modal = document.createElement("div");
  modal.className = "modal-overlay";

  modal.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <h2>${title}</h2>
        <button class="close-modal-btn" type="button">×</button>
      </div>

      ${formHtml}
    </div>
  `;

  document.body.appendChild(modal);

  modal.querySelector(".close-modal-btn").addEventListener("click", () => {
    modal.remove();
  });

  modal.addEventListener("click", (e) => {
    if (e.target === modal) {
      modal.remove();
    }
  });
}


function showCreateStationModal() {
  openModal(
    "Create Station",
    `
      <form id="create-station-form" class="dashboard-form">
        <div class="form-group">
          <label>Station Name</label>
          <input
            type="text"
            name="stationName"
            placeholder="e.g. Cardiovascular Examination"
            required
          />

          <label>Station Description</label>
          <textarea
            name="stationDescription"
            placeholder="Describe the station"
            required
          ></textarea>

          <label>Question Assessment Name</label>
          <input
            type="text"
            name="questionName"
            placeholder="e.g. Cardiology Viva"
          />

          <label>Procedure Assessment Name</label>
          <input
            type="text"
            name="procedureName"
            placeholder="e.g. Heart Examination Procedure"
          />
        </div>

        <button class="form-submit-btn" type="submit">
          Save Station
        </button>
      </form>
    `,
  );

  const form = document.querySelector("#create-station-form");
  form.addEventListener("submit", handleCreateStation);
}


// add user modal
function showAddUserModal(user = null) {
  const isEditMode = user !== null;

  openModal(
    isEditMode ? "Edit User" : "Add User",
    `
    <form id="add-user-form" class="dashboard-form">

    <div class="form-group">
        <label>Role</label>
        <select name="role" class="role-selector">
          <option value="admin" ${user?.role === "admin" ? "selected" : ""}>Admin</option>
          <option value="moderator" ${user?.role === "moderator" ? "selected" : ""}>Moderator</option>
          <option value="student" ${!user || user.role === "student" ? "selected" : ""}>Student</option>
        </select>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label>Surname</label>
          <input type="text" name="surname" placeholder="e.g. Musa" value="${user?.surname || ""}" required />
        </div>

        <div class="form-group">
          <label>Firstname</label>
          <input type="text" name="firstname" placeholder="e.g. Aisha" value="${user?.firstname || ""}" required />
        </div>
      </div>

      <div class="form-group admission-wrapper">
        <label>Admission No</label>
        <input type="text" name="admissionNo" placeholder="e.g. UMCONS/23A BM/020" value="${user?.admissionNo || ""}"
        />
      </div>
      
      <div class="form-row">
        <div class="form-group">
          <label>Username</label>
          <input type="text" name="username" value="${user?.username || ""}" required />
        </div>

        <div class="form-group">
          <label>${isEditMode ? "New Password" : "Password"}</label>
          <input type="password" name="password" ${isEditMode ? "" : "required"} />
       </div>
      </div>

      <button class="form-submit-btn" type="submit">
        ${isEditMode ? "Update User" : "Add User"}
      </button>
    </form>
  `,
  );

  const roleSelect = document.querySelector(".role-selector");
  const admissionWrapper = document.querySelector(".admission-wrapper");

  roleSelect.addEventListener("change", () => {
    admissionWrapper.style.display =
      roleSelect.value === "student" ? "block" : "none";
  });

  admissionWrapper.style.display =
    roleSelect.value === "student" ? "block" : "none";

  const form = document.querySelector("#add-user-form");

  form.addEventListener("submit", (e) => handleAddUser(e, user));
}


async function handleCreateStation(e) {
  e.preventDefault();

  const formData = new FormData(e.target);

  const stationName = formData.get("stationName").trim();
  const stationDescription = formData.get("stationDescription").trim();
  const questionName = formData.get("questionName").trim();
  const procedureName = formData.get("procedureName").trim();

  await withLoadingOverlay("Creating station", async () => {
    const response = await createStationRemote(
      stationName,
      stationDescription,
      questionName,
      procedureName,
    );

    const stationData = response.station;

    const station = createStation(
      stationData.name,
      stationData.description,
      stationData.id,
      false,
    );

    Object.assign(station, stationData);

    const adminContent = document.querySelector("#admin-content");
    renderViewStations(adminContent);

    document.querySelector(".modal-overlay").remove();
  }).catch((error) => {
    notyf.error(error.message || "Failed to create station");
  });
}


function showEditStationModal(station, container) {
  openModal(
    "Edit Station Details",
    `
      <form id="edit-station-form" class="dashboard-form">
        <div class="form-group">
          <label for="edit-station-name">Station Name</label>
          <input
            id="edit-station-name"
            type="text"
            name="stationName"
            value="${station.name}"
            required
          />

          <label for="edit-question-name">Question Assessment Name</label>
          <input
            id="edit-question-name"
            type="text"
            name="questionName"
            value="${station.questionName || ""}"
            required
          />

          <label for="edit-procedure-name">Procedure Assessment Name</label>
          <input
            id="edit-procedure-name"
            type="text"
            name="procedureName"
            value="${station.procedureName || ""}"
            required
          />
        </div>

        <button class="form-submit-btn" type="submit">
          Save Changes
        </button>
      </form>
    `,
  );

  const form = document.querySelector("#edit-station-form");

  form.addEventListener("submit", (event) => {
    handleEditStation(event, station, container);
  });
}


async function handleEditStation(event, station, container) {
  event.preventDefault();

  const formData = new FormData(event.target);

  const name = formData.get("stationName").trim();
  const questionName = formData.get("questionName").trim();
  const procedureName = formData.get("procedureName").trim();

  if (!name || !questionName || !procedureName) {
    notyf.error("All station names are required");
    return;
  }

  await withLoadingOverlay("Updating station details", async () => {
    await updateStationRemote(station.id, {
      name,
      questionName,
      procedureName,
    });

    // Update the local station object.
    station.name = name;
    station.questionName = questionName;
    station.procedureName = procedureName;

    document.querySelector(".modal-overlay").remove();

    renderStationPage(container, station.id);

  }).catch((error) => {
    notyf.error(error.message || "Failed to update station details");
  });
}


function renderStationPage(container, stationId) {
  const station = getStationById(stationId);

  container.innerHTML = "";

  const backBtn = document.createElement("button");
  backBtn.className = "back-btn";
  backBtn.textContent = "← Back";

  backBtn.addEventListener("click", () => {

    // force the user to set timer before exiting the station
    const isTheTimerSet = checkIfStationHasActiveTimers(station.questionTimer.duration, station.procedureTimer.duration)

    if (!isTheTimerSet) {
      showNoticeDialog({title: "Station Timer Configuration", message: "Please set up the station (procedure / question) timer"});

      return;
    }

    renderAdminDashboard(container);

  });
  

  const section = document.createElement("section");
  section.className = "station-management-page";
  section.appendChild(backBtn);

  // station title
  const heading = document.createElement("h2");
  heading.textContent = station.name;
  section.appendChild(heading);

  const editStation = document.createElement("button");
  editStation.type = "button";
  editStation.className = "edit-station-btn";
  editStation.textContent = "Edit Station Details";
  section.appendChild(editStation);

  editStation.addEventListener("click", () => {
  showEditStationModal(station, container);
});

  // procedure box
  const procedureBox = document.createElement("div");
  procedureBox.className = "station-box";

  procedureBox.innerHTML = `
    <h3>${station.procedureName}</h3>
    <p>${station.procedureItems.length} Procedure Items</p>

    <ul class="procedure-list">
      ${station.procedureItems
        .map(
          (item, index) => `
            <li class="procedure-item-row" data-id="${item.id}" >
              ${index + 1}. ${item.description}
              <span class="edit-procedure"> click to edit </span>
            </li>
          `,
        )
        .join("")}
    </ul>

    <label class="timer-toggle">

    <input
      type="checkbox"
      class="procedure-timer-toggle"
      ${station.procedureTimer.enabled ? "checked" : ""}>
      Enable Procedure Timer
    </label>

    <div class="timer-input-wrapper" style="
      ${!station.procedureTimer.enabled ? "display:none" : ""}
     ">

      <input
        type="number"
        class="procedure-timer-input"
        placeholder="Minutes"

        value="${station.procedureTimer.duration || ""}">
        <button class="save-timer-btn">
          save
        </button>
    </div>

    <div>
        <button class="add-procedure-btn"> Add Procedure Item </button>

        <div class="procedure-station-uploader"> 
          <input type="file" id="procedure-import" name="procedure-import" accept=".csv">
          <button class="upload-procedure-btn">Import procedure</button>
        </div>
      
      </div>
  `;

  const addProcedureBtn = procedureBox.querySelector(".add-procedure-btn");

  addProcedureBtn.addEventListener("click", () => {
    showProcedureModal(station.id, container);
  });

  const procedureToggle = procedureBox.querySelector(".procedure-timer-toggle");

  const procedureInput = procedureBox.querySelector(".procedure-timer-input");

  procedureToggle.addEventListener("change", async () => {
    await toggleProcedureTimer(station.id);

    if (!procedureToggle.checked) {
      await setProcedureTimerDuration(station.id, 0);
    }
    renderStationPage(container, station.id);
  });

  procedureInput.addEventListener("change", async () => {
    const seconds = Number(procedureInput.value);

    await setProcedureTimerDuration(station.id, seconds);
  });

  // edit procedure
  const procedureList =
  procedureBox.querySelector(".procedure-list");

procedureList.addEventListener(
  "click",
  (e) => {

    const row =
      e.target.closest(
        ".procedure-item-row"
      );

    if (!row) return;

    const procedureId =
      row.dataset.id;

    const procedure =
      station.procedureItems.find(
        item => item.id === procedureId
      );

    showProcedureModal(
      station.id,
      container,
      procedure
    );
  }
);



  // question box
  const questionBox = document.createElement("div");

  questionBox.className = "station-box";

  questionBox.innerHTML = `
    <h3>${station.questionName}</h3>
    <p>${station.questions.length} Questions</p>

    <ul class="question-list">

      ${station.questions
        .map(
          (question, index) => `
            <li class="question-item-row" data-id="${question.id}">
              ${index + 1}. ${question.description}
              <span class="edit-question"> click to edit </span>
            </li>
          `,
        )
        .join("")}

    </ul>

    <label class="timer-toggle">

    <input
      type="checkbox"
      class="question-timer-toggle"
      ${station.questionTimer.enabled ? "checked" : ""}>
      Enable Question Timer
    </label>

    <div class="timer-input-wrapper" style="
      ${!station.questionTimer.enabled ? "display:none" : ""}
     ">

      <input
        type="number"
        class="question-timer-input"
        placeholder="Minutes"

        value="${station.questionTimer.duration || ""}">

        <button class="save-timer-btn">
          save
        </button>
      </div>

      <div>

        <button class="add-question-btn"> Add Question </button>

        <div class="question-station-uploader"> 
          <input type="file" id="question-import" name="question-import" accept=".csv">
          <button class="upload-question-btn">Import question</button>
        </div>
      
      </div>
  `;

  // add question to the station
  const addQuestionBtn = questionBox.querySelector(".add-question-btn");

  addQuestionBtn.addEventListener("click", () => {
    showQuestionModal(station.id, container);
  });

  const questionToggle = questionBox.querySelector(".question-timer-toggle");

  const questionInput = questionBox.querySelector(".question-timer-input");

  questionToggle.addEventListener("change", async () => {
    await toggleQuestionTimer(station.id);

    if (!questionToggle.checked) {
      await setQuestionTimerDuration(station.id, 0);
    }
    renderStationPage(container, station.id);
  });

  questionInput.addEventListener("change", async () => {
    const seconds = Number(questionInput.value);

    await setQuestionTimerDuration(station.id, seconds);
  });


  // edit question
  const questionList = questionBox.querySelector(".question-list");

questionList.addEventListener(
  "click",
  (e) => {

    const row =
      e.target.closest(
        ".question-item-row"
      );

    if (!row) return;

    const questionId =
      row.dataset.id;

    const question =
      station.questions.find(
        q => q.id === questionId
      );

    showQuestionModal(
      station.id,
      container,
      question,
    );
  }
);


  const grid = document.createElement("div");
  grid.className = "station-grid";

  grid.appendChild(procedureBox);
  grid.appendChild(questionBox);
  section.appendChild(grid);

  const resultSection = document.createElement("section");
  resultSection.className = "station-result-section";

  // see if there is result in this station and display it
  const results = getStationResults(station.id);

  resultSection.innerHTML = ` 
  
  <div class="result-header">
      <div> 
        <h2>
            Station Results
        </h2>

        <span class="result-arrow">
            ▼
        </span>
      </div>
       <button class="refresh-result-btn">
        ↻
      </button>
  </div>

  <div class="result-content">

      <div class="result-station-card">

          <table class="result-table">

              <thead>

                  <tr>

                      <th>Firstname</th>
                      <th>Lastname</th>
                      <th>Adm No</th>

                      <th>Proc Score</th>
                      <th>Proc %</th>

                      <th>Q Score</th>
                      <th>Q %</th>

                  </tr>

              </thead>

              <tbody class="result-row">
 
              </tbody>

          </table>

          <button class="download-result-btn">Download Result</button>

      </div>

  </div>
  `;

  displayResult(station, resultSection.querySelector("tbody"));
  refreshStationResultTable(station, resultSection.querySelector("tbody"));

  section.appendChild(resultSection);

  const resultHeader = resultSection.querySelector(".result-header");

  const resultContent = resultSection.querySelector(".result-content");

  const arrow = resultSection.querySelector(".result-arrow");
  const refreshBtn = resultSection.querySelector(".refresh-result-btn");
  const downloadBtn = resultSection.querySelector(".download-result-btn");
  const tbody = resultSection.querySelector("tbody");

  resultContent.style.display = "none";
  arrow.addEventListener("click", () => {
    const isHidden = resultContent.style.display === "none";

    resultContent.style.display = isHidden ? "block" : "none";

    arrow.textContent = isHidden ? "▲" : "▼";
  });

  refreshBtn.addEventListener("click", async () => {
    refreshBtn.disabled = true;
    try {
      await refreshStationResultTable(station, tbody);
    } finally {
      refreshBtn.disabled = false;
    }
  });

  const stationResultsRefreshInterval = setInterval(() => {
    if (!resultSection.isConnected) {
      clearInterval(stationResultsRefreshInterval);
      return;
    }

    if (!refreshBtn.disabled) {
      refreshBtn.disabled = true;
      void refreshStationResultTable(station, tbody, true).finally(() => {
        refreshBtn.disabled = false;
      });
    }
  }, 15000);

  downloadBtn.addEventListener("click", async () => {
    try {
      
      const csv = await apiRequest(`/stations/${station.id}/results.csv`, {
        method: "GET",
      });

      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${station.name.toLowerCase().replace(/[^a-z0-9-_]+/g, "-")}-results.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      notyf.error(error.message || "Failed to download result CSV");
    }
  });

  container.appendChild(section);

  // bulk input questions to the station
  const stationQuestionUploader = container.querySelector(
    ".question-station-uploader",
  );

  stationQuestionUploader.addEventListener("click", (e) => {
    if (e.target.closest(".upload-question-btn")) {
      const csvFile = document.querySelector("#question-import");
      if (csvFile.files.length === 0) return;

      const question = csvFile.files[0];

      importQuestions(question, stationId, () => {
        renderStationPage(container, stationId);
      });
    }
  });

  // bulk input procedure items to the station
  const stationProcedureUploader = container.querySelector(
    ".procedure-station-uploader",
  );

  stationProcedureUploader.addEventListener("click", (e) => {
    if (e.target.closest(".upload-procedure-btn")) {
      const csvFile = document.querySelector("#procedure-import");
      if (csvFile.files.length === 0) return;

      const procedureItem = csvFile.files[0];

      importProcedureItems(procedureItem, stationId, () => {
        renderStationPage(container, stationId);
      });
    }
  });
}

function showProcedureModal(stationId, container, procedure = null) {

  const overlay = document.createElement("div");
  const isEditMode = procedure !== null;

  overlay.className = "modal-overlay";

  overlay.innerHTML = `
    <div class="modal">

      <div class="title">
        <h2>${isEditMode ? "Edit Procedure Item" : "Add Procedure Item"} </h2>
        <button class="close-modal-btn" type="button">×</button>
      </div>
    
      <form id="procedure-form">

        <textarea name="description"
        placeholder="Procedure description" required >
        ${procedure?.description || ""}
        </textarea>

        ${isEditMode
          ? `<input
              type="text"
              name="scoreOptions"
              value="${procedure?.scoreOptions?.length
                ? procedure.scoreOptions
                : procedure?.kind === "heading" ? "0,0" : ""}"
              placeholder="Score options, e.g. 0, 0.25, 0.5, 1"
              required
            >`
          : `<input
              type="number"
              name="maximumMark"
              min="0"
              step="any"
              placeholder="Maximum mark (0 creates a subheading)"
              required
            >`}

        <div class="dialog-actions">
          ${
            isEditMode
              ? '<button type="button" class="delete-procedure-btn">Delete</button>'
              : ""
          }

          <button type="submit">
            ${isEditMode ? "Update Procedure" : "Save Procedure"}
          </button>
        </div>

      </form>

    </div>
  `;

  document.body.appendChild(overlay);

  const form = overlay.querySelector("#procedure-form");

  const closeModal = overlay.querySelector(".close-modal-btn");
  closeModal.addEventListener("click", (e) => {
    const event = e.target;

    if (event == closeModal) {
      overlay.remove();
    }
  });

  form.addEventListener("submit", (e) => {
    handleProcedureSubmit(e, stationId, container, procedure);
  });

  if (isEditMode) {
    const deleteBtn = overlay.querySelector(".delete-procedure-btn");
    deleteBtn.addEventListener("click", () => {
      showConfirmDialog({
        title: "Delete Procedure",
        message: "Are you sure you want to delete this procedure item?",
        async onConfirm() {
          try {
            const deleted = await deleteProcedureItem(stationId, procedure.id);
            if (!deleted) {
              notyf.error("Procedure item was not found. Refresh the station and try again.");
              return;
            }

            overlay.remove();
            renderStationPage(container, stationId);
            notyf.success("Procedure item deleted successfully.");
          } catch (error) {
            notyf.error(error.message || "Failed to delete procedure item.");
          }
        },
      });
    });
  }
}

async function handleProcedureSubmit(e, stationId, container, procedure) {
  e.preventDefault();

  const isEditMode = procedure !== null;

  const formData = new FormData(e.target);
  const description = formData.get("description")?.trim();
  if (!description) {
    notyf.error("Enter a procedure description.");
    return;
  }

  let scoreOptions;
  let kind = procedure?.kind || "scored";

  if (isEditMode) {
    scoreOptions = formData.get("scoreOptions").split(",").map(Number);
    if (
      scoreOptions.length < 2 ||
      scoreOptions.some((score) => !Number.isFinite(score) || score < 0)
    ) {
      notyf.error("Enter at least two valid, non-negative score options.");
      return;
    }
  } else {
    const rawMaximumMark = formData.get("maximumMark")?.trim();
    const maximumMark = Number(rawMaximumMark);
    if (
      rawMaximumMark === "" ||
      !Number.isFinite(maximumMark) ||
      maximumMark < 0
    ) {
      notyf.error("Enter a valid, non-negative maximum mark.");
      return;
    }

    kind = maximumMark === 0 ? "heading" : "scored";
    scoreOptions = getProcedureScoreOptions(maximumMark);
  }

  await withLoadingOverlay(
    isEditMode ? "Updating procedure item" : "Creating procedure item",
    async () => {
      if (isEditMode) {
        await updateProcedureItem(
          stationId,
          procedure.id,
          description,
          scoreOptions,
        );
      } else {
        const response = await createProcedureItemRemote(stationId, {
          description,
          scoreOptions,
          kind,
        });

        addProcedureToStation(
          stationId,
          description,
          scoreOptions,
          response?.item?.id,
          kind,
        );
      }

      document.querySelector(".modal-overlay").remove();
      renderStationPage(container, stationId);
    },
  ).catch((error) => {
    notyf.error(error.message || "Failed to save procedure item");
  });
}

function showQuestionModal(stationId, container, question = null) {
  const overlay = document.createElement("div");

  overlay.className = "modal-overlay";

  const isEditMode = question !== null;

  overlay.innerHTML = `
    <div class="modal">

      <div class="title">
        <h2> ${isEditMode ? "Edit Question" : "Add Question"} </h2>
        <button class="close-modal-btn" type="button">×</button>
      </div>

      <form id="question-form">

        <textarea name="description"
        placeholder="Question" required >${question?.description || ""}
        </textarea>

        <input
          type="text"
          name="option1"
          placeholder="Option 1"
          value="${question?.options[0] || ""}"
          required
        >

        <input
          type="text"
          name="option2"
          placeholder="Option 2"
          value="${question?.options[1] || ""}"
          required
        >

        <input
          type="text"
          name="option3"
          placeholder="Option 3"
          value="${question?.options[2] || ""}"
          required
        >

        <input
          type="text"
          name="option4"
          placeholder="Option 4"
          value="${question?.options[3] || ""}"
          required
        >

        <input
          type="text"
          name="answer"
          placeholder="Correct Answer"
          value="${question?.answer || ""}"
          required
        >

        <input
          type="number"
          name="mark"
          min="0.01"
          step="any"
          placeholder="Mark"
          value="${question?.mark || ""}"
          required
        >

      <div class="dialog-actions">
        ${
          isEditMode
            ? '<button type="button" class="delete-question-btn">Delete</button>'
            : ""
        }

        <button type="submit">
          ${isEditMode ? "Update Question" : "Save Question"}
        </button>
      </div>

      </form>

    </div>
  `;

  document.body.appendChild(overlay);

  const closeModal = overlay.querySelector(".close-modal-btn");
  closeModal.addEventListener("click", (e) => {
    const event = e.target;

    if (event == closeModal) {
      overlay.remove();
    }
  });

  const form = overlay.querySelector("#question-form");

  form.addEventListener("submit", (e) => {
    handleQuestionSubmit(e, stationId, container, question);
  });

  if (isEditMode) {
    const deleteBtn = overlay.querySelector(".delete-question-btn");
    deleteBtn.addEventListener("click", () => {
      showConfirmDialog({
        title: "Delete Question",
        message: "Are you sure you want to delete this question?",
        async onConfirm() {
          try {
            const deleted = await deleteQuestionItem(stationId, question.id);
            if (!deleted) {
              notyf.error("Question was not found. Refresh the station and try again.");
              return;
            }

            overlay.remove();
            renderStationPage(container, stationId);
            notyf.success("Question deleted successfully.");
          } catch (error) {
            notyf.error(error.message || "Failed to delete question.");
          }
        },
      });
    });
  }
}

async function handleQuestionSubmit(e, stationId, container, question) {
  e.preventDefault();

    const formData = new FormData(e.target);
    const description = formData.get("description");
    const options = [
    formData.get("option1"),
    formData.get("option2"),
    formData.get("option3"),
    formData.get("option4"),
  ];

  const answer = formData.get("answer");
  const mark = Number(formData.get("mark"));

  if (!Number.isFinite(mark) || mark <= 0) {
    notyf.error("Question marks must be a positive number.");
    return;
  }


  const isEditMode = question !== null;

  await withLoadingOverlay(
    isEditMode ? "Updating question" : "Creating question",
    async () => {
      if (isEditMode) {
        await updateQuestionItem(
          stationId,
          question.id,
          description,
          options,
          answer,
          mark,
        );
      } else {
        await createQuestionRemote(stationId, {
          description,
          options,
          answer,
          mark,
        });

        addQuestionToStation(stationId, description, options, answer, mark);
      }

      document.querySelector(".modal-overlay").remove();
      renderStationPage(container, stationId);
    },
  ).catch((error) => {
    notyf.error(error.message || "Failed to save question");
  });
}


async function handleAddUser(e, existingUser = null) {
  e.preventDefault();

  const formData = new FormData(e.target);
  const surname = formData.get("surname");
  const firstname = formData.get("firstname");
  const username = formData.get("username");
  const password = formData.get("password");
  const role = formData.get("role");
  const admissionNo = role === "student" ? formData.get("admissionNo") : null;

  if (existingUser) {
    await withLoadingOverlay("Updating user", async () => {
      await updateUser(existingUser.id, {
        surname,
        firstname,
        username,
        role,
        admissionNo,
        password: password || undefined,
      });

      notyf.success("user updated successfully!");
    }).catch((error) => {
      notyf.error(error.message || "Failed to update user");
    });
  } else {
    await withLoadingOverlay("Creating user", async () => {
      const response = await createUserRemote({
        surname,
        firstname,
        admissionNo,
        username,
        password,
        role,
        image: "",
      });

      createUser(
        response.user.surname,
        response.user.firstname,
        response.user.admissionNo,
        response.user.username,
        null,
        response.user.role,
        response.user.id,
        response.user.image,
        false,
      );

      notyf.success("user created successfully!");
    }).catch((error) => {
      notyf.error(error.message || "Failed to create user");
    });
  }

  renderUsers(document.querySelector("#content"));
  document.querySelector(".modal-overlay").remove();
}

function renderUsers(container) {
  container.innerHTML = "";

  const section = document.createElement("section");
  section.className = "admin-page";

  const backBtn = document.createElement("button");

  backBtn.className = "back-btn";

  backBtn.textContent = "← Back";

  backBtn.addEventListener("click", () => {
    renderAdminDashboard(container);
  });

  container.appendChild(backBtn);

  const users = getAllUsers();

  section.innerHTML = `

    <h2>
        All Users
    </h2>

    <div class="result-station-card">

        <div class="bulk-user-actions">
            <label>
                <input type="checkbox" class="select-all-users">
                Select all
            </label>
            <span class="selected-user-count">0 selected</span>
            <button class="bulk-delete-users-btn" type="button" disabled>
                Delete selected
            </button>
        </div>

        <table class="result-table">

            <thead>

                <tr>
                    <th>Select</th>
                    <th>S/N</th>

                    <th>Firstname</th>

                    <th>Lastname</th>

                    <th>Username</th>

                    <th>Role</th>

                    <th>Admission No</th>

                    <th>Actions</th>

                </tr>

            </thead>

            <tbody>

            </tbody>

        </table>

    </div>

    `;

  container.appendChild(section);

  const uploaderDiv = document.createElement("div");
  uploaderDiv.className = "uploader";
  container.appendChild(uploaderDiv);

  const file = document.createElement("input");
  file.setAttribute("type", "file");
  file.setAttribute("name", "csv-upload");
  file.setAttribute("id", "csv-upload");
  file.setAttribute("accept", ".csv");
  uploaderDiv.appendChild(file);

  const importBtn = document.createElement("button");
  importBtn.className = "import-btn";
  importBtn.textContent = "Import user";
  uploaderDiv.appendChild(importBtn);

  const tbody = section.querySelector("tbody");

  if (users.length === 0) {
    tbody.innerHTML = `

        <tr>

            <td
            colspan="8"
            style="
            text-align:center
            "
            >

            No users found

            </td>

        </tr> 

        `;
  }

  users.forEach((user, index) => {
    if (users.length === 0) return;

    tbody.innerHTML += `

        <tr class="user-data">

            <td>
                <input
                    type="checkbox"
                    class="user-select-checkbox"
                    data-user-id="${user.id}"
                    aria-label="Select ${user.firstname} ${user.surname}"
                >
            </td>

            <td>
            ${index + 1}
            </td>

            <td>
            ${user.firstname}
            </td>

            <td>
            ${user.surname}
            </td>

            <td>
            ${user.username}
            </td>

            <td>
            ${user.role}
            </td>

            <td>
            ${user.admissionNo || "-"}
            </td>

            <td>

            <button
                class="edit-user-btn"
                data-user-id=
                "${user.id}"
                >

                Edit

                </button>

                <button
                class="delete-user-btn"
                data-user-id=
                "${user.id}"
                >

                Delete

                </button>

            </td>

        </tr>

        `;
  });

  const selectAll = section.querySelector(".select-all-users");
  const selectedCount = section.querySelector(".selected-user-count");
  const bulkDeleteButton = section.querySelector(".bulk-delete-users-btn");
  const updateSelectionControls = () => {
    const checkboxes = [...tbody.querySelectorAll(".user-select-checkbox")];
    const selected = checkboxes.filter((checkbox) => checkbox.checked);
    selectedCount.textContent = `${selected.length} selected`;
    bulkDeleteButton.disabled = selected.length === 0;
    selectAll.checked = checkboxes.length > 0 && selected.length === checkboxes.length;
    selectAll.indeterminate = selected.length > 0 && selected.length < checkboxes.length;
  };

  selectAll.addEventListener("change", () => {
    tbody.querySelectorAll(".user-select-checkbox").forEach((checkbox) => {
      checkbox.checked = selectAll.checked;
    });
    updateSelectionControls();
  });

  tbody.addEventListener("change", (e) => {
    if (e.target.matches(".user-select-checkbox")) updateSelectionControls();
  });

  bulkDeleteButton.addEventListener("click", () => {
    const selectedUserIds = [...tbody.querySelectorAll(".user-select-checkbox:checked")]
      .map((checkbox) => checkbox.dataset.userId);
    const selectedUsers = selectedUserIds
      .map((userId) => getUserById(userId))
      .filter(Boolean);

    if (selectedUsers.length === 0) return;

    showConfirmDialog({
      title: "Delete selected users",
      message: `Delete ${selectedUsers.length} selected user(s) and their assessment data? This cannot be undone.`,
      async onConfirm() {
        await withLoadingOverlay("Deleting selected users", async () => {
          let deletedCount = 0;
          for (const user of selectedUsers) {
            if (!(await deleteUser(user.id))) break;
            deletedCount++;
          }
          renderUsers(container);
          if (deletedCount === selectedUsers.length) {
            notyf.success(`${deletedCount} user(s) deleted`);
          } else if (deletedCount > 0) {
            notyf.error(`${deletedCount} deleted; remaining users could not be deleted`);
          }
        }).catch((error) => {
          notyf.error(error.message || "Failed to delete selected users");
        });
      },
    });
  });

  tbody.addEventListener("click", (e) => {
    if (e.target.classList.contains("edit-user-btn")) {
      const userId = e.target.dataset.userId;
      const user = getUserById(userId);
      showAddUserModal(user);
      return;
    }

    if (e.target.classList.contains("delete-user-btn")) {
      const userId = e.target.dataset.userId;
      const user = getUserById(userId);

      showConfirmDialog({
        title: "delete user",
        message: `Are you sure you want to delete this user ${user.firstname} ${user.surname} and all it's data`,
        async onConfirm() {
          await withLoadingOverlay("Deleting user", async () => {
            const deleted = await deleteUser(userId);
            renderUsers(container);
            if (deleted) notyf.success("user removed successfully");
          }).catch((error) => {
            notyf.error(error.message || "Failed to delete user");
          });
        },
      });
    }
  });

  // handle user upload
  const uploadDiv = container.querySelector(".uploader");

  uploadDiv.addEventListener("click", (e) => {
    if (e.target.closest(".import-btn")) {
      const csvFile = document.querySelector("#csv-upload");
      if (csvFile.files.length === 0) return;

      const userList = csvFile.files[0];

      importUsers(userList, () => {
        renderUsers(container);
      });
    }
  });
}

async function refreshStationResultTable(station, element, silent = false) {
  try {
    // The local store is only a startup snapshot and can be stale while
    // students rotate between computers. Read the station rows from PostgreSQL.
    const { results = [] } = await apiRequest(
      `/stations/${station.id}/results`,
      { method: "GET" },
    );
    displayResult(station, element, results);
  } catch (error) {
    if (!silent) {
      notyf.error(error.message || "Failed to refresh station results");
    }
  }
}

async function downloadAllStationResults() {
  try {
    const csv = await apiRequest("/results.csv", { method: "GET" });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "oscii-all-stations-results.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    notyf.success("Combined station results downloaded");
  } catch (error) {
    notyf.error(error.message || "Failed to download combined results");
  }
}

function displayResult(station, element, results = getStationResults(station.id)) {
  element.innerHTML = "";

  results.forEach((studentResult) => {
    const student = getUserById(studentResult.studentId);

    if (student) {
      const metrics = getStationScoreMetrics(station, studentResult);
      element.innerHTML += `

      <tr>
        <td>${student.firstname} </td>
        <td>${student.surname} </td>
        <td>${student.admissionNo} </td>
        <td>${formatScore(metrics.procedureEarned)}</td>
        <td>${metrics.procedurePercentage === null ? "—" : metrics.procedurePercentage.toFixed(2)}</td>
        <td>${metrics.questionEarned.toFixed(2)}</td>
        <td>${metrics.questionPercentage === null ? "—" : metrics.questionPercentage.toFixed(2)}</td>
      
      </tr>
    `;
    }
  });
}

function renderCombinedResults(container) {
  const stations = Object.values(getAllStations());

  container.innerHTML = `
    <section class="submission-monitor combined-results">
      <div class="submission-monitor-header">
        <div>
          <h2>Combined Station Results</h2>
          <p>View every student’s result across all stations in one table.</p>
        </div>
        <div>
          <button class="refresh-combined-results-btn primary-btn" type="button">Refresh</button>
          <button class="download-combined-results-btn primary-btn" type="button">Download CSV</button>
        </div>
      </div>
      <p class="combined-results-state" role="status">Loading latest results…</p>
      <div class="table-wrapper">
        <table class="combined-results-table"></table>
      </div>
    </section>
  `;

  const state = container.querySelector(".combined-results-state");
  const table = container.querySelector(".combined-results-table");
  const refreshButton = container.querySelector(".refresh-combined-results-btn");
  const combinedResultsSection = container.querySelector(".combined-results");

  const refresh = async (silent = false) => {
    refreshButton.disabled = true;
    state.textContent = "Loading latest results…";

    try {
      const [{ results = [] }, globalAssessments] = await Promise.all([
        apiRequest("/results", { method: "GET" }),
        getGlobalAssessments(),
      ]);
      renderCombinedResultTable(table, stations, results, globalAssessments);
      state.textContent = `Updated ${new Date().toLocaleTimeString()}`;
    } catch (error) {
      state.textContent = "Could not load the latest results.";
      if (!silent) {
        notyf.error(error.message || "Failed to refresh combined results");
      }
    } finally {
      refreshButton.disabled = false;
    }
  };

  refreshButton.addEventListener("click", () => refresh());
  container
    .querySelector(".download-combined-results-btn")
    .addEventListener("click", downloadAllStationResults);

  void refresh();

  const combinedResultsRefreshInterval = setInterval(() => {
    if (!combinedResultsSection.isConnected) {
      clearInterval(combinedResultsRefreshInterval);
      return;
    }

    if (!refreshButton.disabled) void refresh(true);
  }, 15000);
}

function renderCombinedResultTable(table, stations, results, globalAssessments) {
  const students = globalAssessments.students || [];
  const globalConfigByType = new Map(
    (globalAssessments.configs || []).map((config) => [config.assessmentType, config]),
  );
  const globalResultByStudentAndType = new Map(
    (globalAssessments.results || []).map((result) => [
      `${result.studentId}:${result.assessmentType}`,
      result,
    ]),
  );
  const resultsByStudentAndStation = new Map(
    results.map((result) => [
      `${result.studentId}:${result.stationId}`,
      result,
    ]),
  );
  const thead = document.createElement("thead");
  const stationHeaderRow = document.createElement("tr");
  const detailsHeader = document.createElement("th");
  detailsHeader.colSpan = 3;
  detailsHeader.rowSpan = 2;
  detailsHeader.textContent = "Student";
  stationHeaderRow.appendChild(detailsHeader);

  stations.forEach((station) => {
    const cell = document.createElement("th");
    cell.colSpan = 4;
    cell.textContent = station.name;
    cell.classList.add("station-group-end");
    stationHeaderRow.appendChild(cell);
  });

  ["Viva Score", "Research Score"].forEach((label) => {
    const cell = document.createElement("th");
    cell.rowSpan = 2;
    cell.textContent = label;
    cell.classList.add("global-assessment-result-header");
    stationHeaderRow.appendChild(cell);
  });

  ["Cumulative %", "Remark"].forEach((label) => {
    const cell = document.createElement("th");
    cell.rowSpan = 2;
    cell.textContent = label;
    cell.classList.add("cumulative-result-header");
    stationHeaderRow.appendChild(cell);
  });

  const metricHeaderRow = document.createElement("tr");
  stations.forEach(() => {
    ["Procedure Score", "Procedure %", "Question Score", "Question %"].forEach(
      (header, index) => {
        const cell = document.createElement("th");
        cell.textContent = header;
        if (index === 3) {
          cell.classList.add("station-group-end");
        }
        metricHeaderRow.appendChild(cell);
      },
    );
  });
  thead.append(stationHeaderRow, metricHeaderRow);

  const tbody = document.createElement("tbody");
  students.forEach((student) => {
    const row = document.createElement("tr");
    [student.admissionNo || "", student.firstname, student.surname].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.appendChild(cell);
    });

    let totalEarned = 0;
    let totalPossible = 0;

    for (const station of stations) {
      const result = resultsByStudentAndStation.get(
        `${student.id}:${station.id}`,
      );
      const metrics = getStationScoreMetrics(station, result);
      totalEarned += metrics.earned;
      totalPossible += metrics.maximum;

      [
        formatScore(metrics.procedureEarned),
        metrics.procedurePercentage === null ? "—" : metrics.procedurePercentage.toFixed(2),
        metrics.questionEarned.toFixed(2),
        metrics.questionPercentage === null ? "—" : metrics.questionPercentage.toFixed(2),
      ].forEach((value, index) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        if (index === 3) cell.classList.add("station-group-end");
        row.appendChild(cell);
      });
    }

    for (const assessmentType of ["viva", "research"]) {
      const config = globalConfigByType.get(assessmentType);
      const globalResult = globalResultByStudentAndType.get(
        `${student.id}:${assessmentType}`,
      );
      let value = "N/A";
      if (config?.enabled) {
        const maximumMark = globalResult?.maximumMark ?? config.maximumMark;
        const score = globalResult?.score ?? 0;
        totalEarned += score;
        totalPossible += maximumMark;
        value = globalResult ? `${score} / ${maximumMark}` : `Not recorded / ${maximumMark}`;
      }
      const cell = document.createElement("td");
      cell.textContent = value;
      cell.classList.add("global-assessment-result-cell");
      row.appendChild(cell);
    }

    const cumulativePercentage = totalPossible > 0
      ? (totalEarned / totalPossible) * 100
      : null;
    const percentageCell = document.createElement("td");
    percentageCell.textContent = cumulativePercentage === null
      ? "N/A"
      : cumulativePercentage.toFixed(2);
    percentageCell.classList.add("cumulative-percentage-cell");
    row.appendChild(percentageCell);

    const remarkCell = document.createElement("td");
    const remark = cumulativePercentage === null
      ? "N/A"
      : cumulativePercentage < 50
        ? "Failed"
        : "Passed";
    remarkCell.textContent = remark;
    remarkCell.classList.add("result-remark-cell");
    if (remark !== "N/A") {
      remarkCell.classList.add(remark === "Passed" ? "result-passed" : "result-failed");
    }
    row.appendChild(remarkCell);
    tbody.appendChild(row);
  });

  table.replaceChildren(thead, tbody);
}


export function renderSubmissionMonitor(container) {
  const stations = Object.values(getAllStations());

  container.innerHTML = `
    <section class="submission-monitor">
      <div class="submission-monitor-header">
        <div>
          <h2>Submission Monitor</h2>
          <p>Monitor student question and procedure assessments across stations.</p>
        </div>
        <button class="refresh-submission-monitor-btn primary-btn" type="button">Refresh</button>
      </div>
      <p class="submission-monitor-state" role="status">Loading latest submissions…</p>

      <div class="table-wrapper">
        <table class="submission-table">
          <thead>
            <tr>
              <th>S/N</th>
              <th>Admission Number</th>
              ${stations
                .map(
                  (station) => `
                    <th>${station.questionName.at(0)}-${station.questionName.at(-1)}</th>
                    <th>${station.procedureName.at(0)}-${station.procedureName.at(-1)}</th>
                  `,
                )
                .join("")}
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      </div>
    </section>
  `;

  const refreshButton = container.querySelector(
    ".refresh-submission-monitor-btn",
  );
  const state = container.querySelector(".submission-monitor-state");
  const tbody = container.querySelector(".submission-table tbody");
  const monitor = container.querySelector(".submission-monitor");

  const refresh = async (silent = false) => {
    refreshButton.disabled = true;
    state.textContent = "Loading latest submissions…";

    try {
      const { results = [] } = await apiRequest("/results", {
        method: "GET",
      });
      renderSubmissionMonitorRows(tbody, stations, results);
      state.textContent = `Updated ${new Date().toLocaleTimeString()}`;
    } catch (error) {
      state.textContent = "Could not load the latest submissions.";
      if (!silent) {
        notyf.error(error.message || "Failed to refresh submission monitor");
      }
    } finally {
      refreshButton.disabled = false;
    }
  };

  refreshButton.addEventListener("click", () => refresh());
  void refresh();

  const refreshInterval = setInterval(() => {
    if (!monitor.isConnected) {
      clearInterval(refreshInterval);
      return;
    }

    if (!refreshButton.disabled) void refresh(true);
  }, 15000);
}

function renderSubmissionMonitorRows(tbody, stations, results) {
  const submittedStudentIds = new Set(
    results
      .filter(
        (result) =>
          result.status?.question === "completed" ||
          result.status?.procedure === "completed",
      )
      .map((result) => result.studentId),
  );
  const students = getAllUsers().filter(
    (user) => user.role === "student" && submittedStudentIds.has(user.id),
  );
  const resultByStudentAndStation = new Map(
    results.map((result) => [
      `${result.studentId}:${result.stationId}`,
      result,
    ]),
  );

  tbody.innerHTML = students
    .map((student, index) => {
      const stationCells = stations
        .map((station) => {
          const result = resultByStudentAndStation.get(
            `${student.id}:${station.id}`,
          );
          const questionCompleted = result?.status?.question === "completed";
          const procedureCompleted = result?.status?.procedure === "completed";

          return `
            <td>
              <span class="status-mark ${questionCompleted ? "completed" : "incomplete"}">
                ${questionCompleted ? "✓" : "✗"}
              </span>
            </td>
            <td>
              <span class="status-mark ${procedureCompleted ? "completed" : "incomplete"}">
                ${procedureCompleted ? "✓" : "✗"}
              </span>
            </td>
          `;
        })
        .join("");

      return `
        <tr>
          <td>${index + 1}</td>
          <td>${student.admissionNo || ""}</td>
          ${stationCells}
        </tr>
      `;
    })
    .join("");
}

function showStationDeleteDialog(container, article, station) {
  const div = article.querySelector(".station-card-edit-btn");

  div.addEventListener("click", () => {
    showConfirmDialog({
      title: "Delete",
      message: `Are you sure you want to delete ${station.name}`,
      async onConfirm() {
        await withLoadingOverlay("Deleting station", async () => {
          await deleteStation(station.id);
          renderViewStations(container);
        }).catch((error) => {
          notyf.error(error.message || "Failed to delete station");
        });
      },
    });
  });
}
