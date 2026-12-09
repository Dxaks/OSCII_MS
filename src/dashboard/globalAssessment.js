import {
  getGlobalAssessments,
  saveGlobalAssessment,
} from "../app/backendApi.js";
import { notyf, showNoticeDialog } from "../utilities/utility.js";

const labels = {
  viva: "Viva",
  research: "Research",
};

export async function renderGlobalAssessmentView(
  container,
  assessmentType,
  selectedStudentId = null,
  searchValue = "",
) {
  const label = labels[assessmentType];
  container.replaceChildren();
  const section = document.createElement("section");
  section.className = "global-assessment-page";
  const heading = document.createElement("h1");
  heading.textContent = `${label} Assessment`;
  const description = document.createElement("p");
  description.textContent = "Search by admission number, select a student, and record one whole-number mark.";
  const state = document.createElement("p");
  state.className = "global-assessment-state";
  state.textContent = "Loading students and results…";
  section.append(heading, description, state);
  container.appendChild(section);

  try {
    const { configs = [], results = [], students = [] } = await getGlobalAssessments();
    if (!section.isConnected) return;

    const config = configs.find((item) => item.assessmentType === assessmentType);
    if (!config?.enabled) {
      state.textContent = `${label} assessment is currently disabled by the admin.`;
      return;
    }
    state.textContent = `Maximum mark: ${config.maximumMark}. All station procedures and questions must be completed before the first score can be recorded.`;

    const resultByStudent = new Map(
      results
        .filter((result) => result.assessmentType === assessmentType)
        .map((result) => [result.studentId, result]),
    );

    const search = document.createElement("input");
    search.type = "search";
    search.className = "global-assessment-search";
    search.placeholder = "Search admission number";
    search.setAttribute("aria-label", "Search student by admission number");
    search.value = searchValue;
    section.appendChild(search);

    const tableWrapper = document.createElement("div");
    tableWrapper.className = "table-wrapper";
    const table = document.createElement("table");
    table.className = "global-assessment-students-table";
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    ["S/N", "Admission No.", "Student", "Station Status", `${label} Score`, "Action"].forEach((text) => {
      const cell = document.createElement("th");
      cell.textContent = text;
      headerRow.appendChild(cell);
    });
    thead.appendChild(headerRow);
    const tbody = document.createElement("tbody");
    table.append(thead, tbody);
    tableWrapper.appendChild(table);
    section.appendChild(tableWrapper);

    const editorContainer = document.createElement("div");
    editorContainer.className = "global-assessment-editor-container";
    section.appendChild(editorContainer);

    const drawStudents = () => {
      tbody.replaceChildren();
      const term = search.value.trim().toLocaleLowerCase();
      const filteredStudents = students.filter((student) =>
        String(student.admissionNo || "").toLocaleLowerCase().includes(term),
      );

      if (!filteredStudents.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.textContent = "No students match that admission number.";
        row.appendChild(cell);
        tbody.appendChild(row);
        editorContainer.replaceChildren();
        return;
      }

      filteredStudents.forEach((student, index) => {
        const existing = resultByStudent.get(student.id);
        const row = document.createElement("tr");
        [
          String(index + 1),
          student.admissionNo || "—",
          `${student.firstname} ${student.surname}`.trim(),
          student.ready ? "All stations completed" : "Station assessments incomplete",
          existing ? `${existing.score} / ${existing.maximumMark}` : "Not recorded",
        ].forEach((value) => {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.appendChild(cell);
        });

        const actionCell = document.createElement("td");
        const selectButton = document.createElement("button");
        selectButton.type = "button";
        selectButton.className = "primary-btn global-assessment-select-student";
        selectButton.textContent = existing ? "Recorded" : "Select Student";
        selectButton.disabled = Boolean(existing);
        selectButton.addEventListener("click", () => {
          if (!student.ready) {
            showNoticeDialog({
              title: "Station Assessments Incomplete",
              message: `${student.firstname} ${student.surname} has not completed some procedure / question assessments. ${label} scoring is available after all station assessments are complete.`,
            });
            return;
          }
          drawEditor(student, existing);
        });
        actionCell.appendChild(selectButton);
        row.appendChild(actionCell);
        tbody.appendChild(row);
      });
    };

    const drawEditor = (student, existing) => {
      editorContainer.replaceChildren();
      const form = document.createElement("form");
      form.className = "global-assessment-score-form";
      const title = document.createElement("h2");
      title.textContent = `${label} score for ${student.firstname} ${student.surname}`.trim();
      const admission = document.createElement("p");
      admission.textContent = `Admission No.: ${student.admissionNo || "—"}`;
      const scoreLabel = document.createElement("label");
      scoreLabel.textContent = `Score (0–${config.maximumMark})`;
      const scoreInput = document.createElement("input");
      scoreInput.type = "number";
      scoreInput.name = "score";
      scoreInput.min = "0";
      scoreInput.max = String(config.maximumMark);
      scoreInput.step = "1";
      scoreInput.required = true;
      scoreInput.value = String(existing?.score ?? 0);
      scoreLabel.appendChild(scoreInput);
      const saveButton = document.createElement("button");
      saveButton.type = "submit";
      saveButton.className = "primary-btn";
      saveButton.textContent = existing ? "Save Updated Score" : "Record Score";
      form.append(title, admission, scoreLabel, saveButton);
      editorContainer.appendChild(form);

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const score = Number(scoreInput.value);
        if (!Number.isInteger(score) || score < 0 || score > config.maximumMark) {
          notyf.error(`Enter a whole-number score from 0 to ${config.maximumMark}.`);
          return;
        }

        saveButton.disabled = true;
        saveButton.textContent = "Saving…";
        try {
          await saveGlobalAssessment(assessmentType, student.id, {
            score,
            revision: existing?.revision ?? 0,
          });
          notyf.success(`${label} score recorded for ${student.firstname} ${student.surname}.`);
          await renderGlobalAssessmentView(
            container,
            assessmentType,
            student.id,
            search.value,
          );
        } catch (error) {
          notyf.error(error.message || `Failed to save ${label.toLowerCase()} score.`);
          if (error.status === 409) {
            await renderGlobalAssessmentView(
              container,
              assessmentType,
              student.id,
              search.value,
            );
          } else {
            saveButton.disabled = false;
            saveButton.textContent = existing ? "Save Updated Score" : "Record Score";
          }
        }
      });
    };

    search.addEventListener("input", drawStudents);
    drawStudents();
    const selectedStudent = students.find((student) => student.id === selectedStudentId);
    if (selectedStudent) {
      drawEditor(selectedStudent, resultByStudent.get(selectedStudent.id));
    }
  } catch (error) {
    if (section.isConnected) {
      state.textContent = error.message || `Could not load ${label.toLowerCase()} assessments.`;
    }
  }
}
