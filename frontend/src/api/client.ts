import axios from "axios";

export const api = axios.create({
  baseurl : "http://localhost:4000/api",
  headers: { "Content-Type" : "application/json"},
});
