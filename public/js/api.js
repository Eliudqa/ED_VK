let onUnauthorized = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

async function handleResponse(res, expectJson = true) {
  if (res.status === 401 && onUnauthorized) {
    onUnauthorized();
  }
  if (!expectJson) return res;

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(
      typeof data?.error === 'string'
        ? data.error
        : data?.error?.message || `No se pudo completar la operación (error ${res.status}).`
    );
    err.status = res.status;
    err.code = data?.code || 'ERROR';
    throw err;
  }
  return data;
}

export const api = {
  async get(path) {
    const res = await fetch(path, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    return handleResponse(res);
  },

  async post(path, body = {}) {
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'LeccionesVk',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });
    return handleResponse(res);
  },

  async put(path, body = {}) {
    const res = await fetch(path, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'LeccionesVk',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });
    return handleResponse(res);
  },

  async del(path) {
    const res = await fetch(path, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'LeccionesVk',
        Accept: 'application/json',
      },
    });
    return handleResponse(res);
  },

  async uploadPhoto(lessonId, blob, fileName) {
    const res = await fetch(`/api/lessons/${lessonId}/photos`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': blob.type || 'image/jpeg',
        'X-Requested-With': 'LeccionesVk',
        'X-File-Name': encodeURIComponent(fileName || 'foto.jpg'),
        Accept: 'application/json',
      },
      body: blob,
    });
    return handleResponse(res);
  },
};
