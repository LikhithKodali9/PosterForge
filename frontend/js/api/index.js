/*
 * api/index.js - Picks the right backend and exposes it as PF.api.
 */
(function (root) {
  'use strict';
  const PF = (root.PF = root.PF || {});

  /** One error type for the whole app, with an HTTP-like status code. */
  class ApiError extends Error {
    constructor(message, status = 500) { super(message); this.name = 'ApiError'; this.status = status; }
  }
  PF.ApiError = ApiError;

  PF.useApi = function () {
    PF.api = window.PF_CONFIG.apiBase ? PF.httpApi : PF.localApi;
    return PF.api;
  };
})(typeof self !== 'undefined' ? self : this);
