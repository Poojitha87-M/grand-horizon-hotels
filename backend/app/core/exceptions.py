from fastapi import status


class AppError(Exception):
    """Base application exception with HTTP status and machine-readable code."""

    def __init__(
        self,
        message: str,
        *,
        code: str = "app_error",
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: dict | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.details = details or {}


class NotFoundError(AppError):
    def __init__(self, message: str, *, code: str = "not_found", details: dict | None = None) -> None:
        super().__init__(message, code=code, status_code=status.HTTP_404_NOT_FOUND, details=details)


class ConflictError(AppError):
    def __init__(self, message: str, *, code: str = "conflict", details: dict | None = None) -> None:
        super().__init__(message, code=code, status_code=status.HTTP_409_CONFLICT, details=details)


class ValidationAppError(AppError):
    def __init__(self, message: str, *, code: str = "validation_error", details: dict | None = None) -> None:
        super().__init__(
            message,
            code=code,
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            details=details,
        )


class AuthenticationError(AppError):
    def __init__(self, message: str = "Authentication required", *, code: str = "unauthorized") -> None:
        super().__init__(message, code=code, status_code=status.HTTP_401_UNAUTHORIZED)


class ProviderNotConfiguredError(AppError):
    def __init__(self, provider: str, message: str | None = None) -> None:
        super().__init__(
            message
            or f"LLM provider '{provider}' is not configured. Add its API key in backend/.env and restart the server.",
            code="provider_not_configured",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            details={"provider": provider},
        )


class ProviderRateLimitError(AppError):
    def __init__(self, provider: str, message: str | None = None) -> None:
        super().__init__(
            message
            or f"The {provider} service is temporarily rate-limited. Please wait a moment and try again, or contact our front desk.",
            code="rate_limit_exceeded",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            details={"provider": provider},
        )


class ProviderUnavailableError(AppError):
    def __init__(self, provider: str, message: str | None = None) -> None:
        super().__init__(
            message
            or f"Unable to reach the {provider} language model right now. Please try again or reach our front desk directly.",
            code="provider_error",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            details={"provider": provider},
        )
