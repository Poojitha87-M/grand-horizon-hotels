from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin
from app.core.exceptions import AuthenticationError
from app.core.security import create_access_token, verify_password
from app.db.models import AdminUser
from app.db.session import get_db
from app.schemas.auth import AdminProfile, LoginRequest, TokenResponse

router = APIRouter()


@router.post("/login", response_model=TokenResponse, summary="Sign in as a hotel administrator")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = str(payload.email).strip().lower()
    admin = db.query(AdminUser).filter(AdminUser.email == email, AdminUser.is_active.is_(True)).first()
    if not admin or not verify_password(payload.password, admin.hashed_password):
        raise AuthenticationError("Invalid email or password.", code="invalid_credentials")

    token, expires_in = create_access_token(
        subject=admin.email,
        extra_claims={"role": admin.role, "admin_id": admin.id},
    )
    return TokenResponse(
        access_token=token,
        expires_in=expires_in,
        admin=AdminProfile(
            id=admin.id,
            email=admin.email,
            full_name=admin.full_name,
            role=admin.role,
        ),
    )


@router.get("/me", response_model=AdminProfile, summary="Get the currently signed-in admin profile")
def me(admin: AdminUser = Depends(get_current_admin)):
    return AdminProfile(
        id=admin.id,
        email=admin.email,
        full_name=admin.full_name,
        role=admin.role,
    )
