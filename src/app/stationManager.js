import { formatStr, notyf, updateResult } from "../utilities/utility.js";
import { makeId } from "../utilities/id.js";
import { saveStationToLocalStorage } from "./localStorage.js";
import { getAllResults } from "./result.js";
import {
  updateStationRemote,
  deleteStationRemote,
  updateQuestionRemote,
  deleteQuestionRemote,
  updateProcedureItemRemote,
  deleteProcedureItemRemote,
} from "./backendApi.js";

class StationManagement {
  static allStations = {};

  // Stations are keyed by a normalized name so the UI can look them up fast.
  static saveStation(station) {
    const stationKey = formatStr(station.name);

    if (this.allStations[stationKey]) {
      notyf.error(`${station.name} already exist`);
      return false;
    }

    this.allStations[stationKey] = station;
    return true;
  }

  static getStationById(id) {
    return Object.values(this.allStations).find((station) => station.id === id);
  }

  static getStation(stationName) {
    const stationKey = formatStr(stationName);
    return this.allStations[stationKey];
  }

  static getAllStations() {
    return this.allStations;
  }

  static reset() {
    this.allStations = {};
  }
}

class Station {
  constructor(name, description, id, questionName, procedureName) {
    this.name = name;
    this.description = description;

    this.questionName = questionName || `Question ${name}`;
    this.procedureName = procedureName || `Procedure ${name}`;

    this.id = id || makeId();
    this.procedureItems = [];
    this.assignedExaminerIds = [];
    this.questions = [];

    this.questionTimer = {
      enabled: false,
      duration: 0,
    };

    this.procedureTimer = {
      enabled: false,
      duration: 0,
    };
  }

  addProcedure(item) {
    this.procedureItems.push(item);
  }

  addQuestion(question) {
    this.questions.push(question);
  }

  toggleProcedureTimer() {
    if (!this.procedureTimer.enabled) {
      this.procedureTimer.enabled = true;
    } else {
      this.procedureTimer.enabled = false;
      this.procedureTimer.duration = 0;
    }
  }

  setProcedureTimer(seconds) {
    this.procedureTimer.duration = seconds;
  }

  toggleQuestionsTimer() {
    if (!this.questionTimer.enabled) {
      this.questionTimer.enabled = true;
    } else {
      this.questionTimer.enabled = false;
      this.questionTimer.duration = 0;
    }
  }
  setQuestionsTimer(seconds) {
    this.questionTimer.duration = seconds;
  }
}

export function createStation(name, description, id, saveToLocal = true) {
  const station = new Station(name, description, id);
  StationManagement.saveStation(station);

  return station;
}

export function getStation(stationName) {
  return StationManagement.getStation(stationName);
}

export function getStationById(id) {
  return StationManagement.getStationById(id);
}

export function getAllStations() {
  return StationManagement.getAllStations();
}

export function resetStations() {
  StationManagement.reset();
}

// Refresh station definitions without rebuilding users or assessment results.
// Reuse existing station objects by ID so any active references stay valid.
export function replaceStationsFromSnapshot(stations) {
  const currentById = new Map(
    Object.values(StationManagement.allStations).map((station) => [station.id, station]),
  );
  const refreshedStations = {};
  const stationList = Array.isArray(stations)
    ? stations
    : stations && typeof stations === "object"
      ? Object.values(stations)
      : [];

  stationList.forEach((stationData) => {
    if (!stationData?.id || !stationData?.name) return;

    const station = currentById.get(stationData.id) || new Station(
      stationData.name,
      stationData.description,
      stationData.id,
      stationData.questionName,
      stationData.procedureName,
    );
    Object.assign(station, stationData);
    refreshedStations[formatStr(station.name)] = station;
  });

  StationManagement.allStations = refreshedStations;
}

export async function updateStationExaminerAssignments(stationId, examinerIds) {
  const station = StationManagement.getStationById(stationId);
  if (!station) return false;

  const response = await updateStationRemote(stationId, {
    assignedExaminerIds: examinerIds,
  });

  station.assignedExaminerIds = response?.station?.assignedExaminerIds || examinerIds;
  return true;
}

class ProcedureItem {
  constructor(description, scoreOptions, id, kind = "scored") {
    this.id = id || makeId();
    this.description = description;
    this.scoreOptions = scoreOptions;
    this.kind = kind;
  }
}

class Question {
  constructor(description, options, answer, mark, id) {
    this.id = id || makeId();
    this.description = description;
    this.options = options;
    this.answer = answer;
    this.mark = mark;
  }
}

export function addProcedureToStation(
  stationId,
  description,
  scoreOptions,
  id,
  kind = "scored",
) {
  // const station = StationManagement.getStation(stationName);
  const station = StationManagement.getStationById(stationId)

  const procedureItem = new ProcedureItem(description, scoreOptions, id, kind);
  station.addProcedure(procedureItem);

  return true;
}

export function addQuestionToStation(
  stationId,
  description,
  options,
  answer,
  mark,
) {
  const station = StationManagement.getStationById(stationId)

  const question = new Question(description, options, answer, mark);
  station.addQuestion(question);

  return true;
}

export async function toggleProcedureTimer(stationId) {
  const station = StationManagement.getStationById(stationId);

  if (!station) return false;

  station.toggleProcedureTimer();

  await persistStationTimers(station);
  return true;
}

export async function setProcedureTimerDuration(stationId, seconds) {
  const station = StationManagement.getStationById(stationId);

  if (!station) return false;

  station.setProcedureTimer(seconds);

  await persistStationTimers(station);
  return true;
}

export async function setQuestionTimerDuration(stationId, seconds) {
  const station = StationManagement.getStationById(stationId);

  if (!station) return false;

  station.setQuestionsTimer(seconds);

  await persistStationTimers(station);
  return true;
}

export async function toggleQuestionTimer(stationId) {
  const station = StationManagement.getStationById(stationId);

  if (!station) return false;

  station.toggleQuestionsTimer();

  await persistStationTimers(station);
  return true;
}

export async function updateProcedureItem(
  stationId,
  procedureId,
  description,
  scoreOptions,
) {
  const station = StationManagement.getStationById(stationId);
  if (!station) return false;

  const procedureItem = station.procedureItems.find(
    (item) => item.id === procedureId,
  );

  if (!procedureItem) return false;

  procedureItem.description = description;
  procedureItem.scoreOptions = scoreOptions;

  try {
    await updateProcedureItemRemote(stationId, procedureId, {
      description,
      scoreOptions,
    });
  } catch (error) {
    notyf.error(error.message || "Failed to update procedure item");
  }

  return true;
}

export async function deleteProcedureItem(stationId, procedureId) {
  const station = StationManagement.getStationById(stationId);
  if (!station) return false;

  const procedure = station.procedureItems.find((item) => item.id === procedureId);
  if (!procedure) return false;

  await deleteProcedureItemRemote(stationId, procedureId);

  station.procedureItems = station.procedureItems.filter(
    (item) => item.id !== procedureId,
  );

  return true;
}

export async function updateQuestionItem(
  stationId,
  questionId,
  description,
  options,
  answer,
  mark,
) {
  const station = StationManagement.getStationById(stationId);
  if (!station) return false;

  const question = station.questions.find((item) => item.id === questionId);

  if (!question) return false;

  question.description = description;
  question.options = options;
  question.answer = answer;
  question.mark = mark;

  try {
    await updateQuestionRemote(stationId, questionId, {
      description,
      options,
      answer,
      mark,
    });
  } catch (error) {
    notyf.error(error.message || "Failed to update question");
  }

  return true;
}

export async function deleteQuestionItem(stationId, questionId) {
  const station = StationManagement.getStationById(stationId);
  if (!station) return false;

  const targetQuestion = station.questions.find(
    (question) => question.id === questionId,
  );

  if(!targetQuestion) return false;

  await deleteQuestionRemote(station.id, targetQuestion.id);

  station.questions = station.questions.filter(
    (question) => question.id !== questionId,
  );

  return true;
}

export async function deleteStation(stationId) {
  const station = getStationById(stationId);
  if (!station) {
    return false;
  }

  const stationProp = formatStr(station.name);
  const allStations = getAllStations();

  // Remove the station from the in-memory store.
  delete allStations[stationProp];

  // Cascade delete related results because they no longer belong to a valid station.
  const results = getAllResults();

  for (const key in results) {
    const stationReslt = results[key];
    if (stationReslt.stationId === stationId) {
      delete results[key];
    }
  }

  try {
    await deleteStationRemote(stationId);
  } catch (error) {
    notyf.error(error.message || "Failed to delete station on backend");
  }

  return true;
}

async function persistStationTimers(station) {
  try {
    await updateStationRemote(station.id, {
      questionTimer: station.questionTimer,
      procedureTimer: station.procedureTimer,
    });
  } catch (error) {
    notyf.error(error.message || "Failed to update station timers");
  }
}
