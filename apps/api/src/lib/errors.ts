export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code = 'BAD_REQUEST', details?: unknown) => new AppError(400, code, message, details);
export const unauthorized = (message = 'Sesión no válida o expirada.', code = 'UNAUTHORIZED') => new AppError(401, code, message);
export const forbidden = (message = 'No tienes permisos para realizar esta acción.', code = 'FORBIDDEN') => new AppError(403, code, message);
export const notFound = (message = 'Recurso no encontrado.') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string, code = 'CONFLICT') => new AppError(409, code, message);
export const unavailable = (message: string, code = 'UNAVAILABLE') => new AppError(503, code, message);
