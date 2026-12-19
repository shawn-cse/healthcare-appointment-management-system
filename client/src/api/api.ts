import axios from 'axios';

const api = axios.create({ baseURL: '/api' });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('gh_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response && err.response.status === 401) {
      const url = String(err.config?.url || '');
      const sent = err.config?.headers?.get?.('Authorization') ?? err.config?.headers?.Authorization;
      const current = localStorage.getItem('gh_token');
      if (!url.includes('/auth/login') && sent === (current ? `Bearer ${current}` : undefined)) {
        localStorage.removeItem('gh_token');
        localStorage.removeItem('gh_user');
        window.dispatchEvent(new Event('gh:unauthorized'));
      }
    }
    return Promise.reject(err);
  }
);

export function getApiErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: string; message?: string } | undefined;
    if (data?.error) return data.error;
    if (data?.message) return data.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export default api;
