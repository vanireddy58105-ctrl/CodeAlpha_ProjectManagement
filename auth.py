import hashlib
import secrets
from datetime import datetime, timedelta
from fastapi import Header, HTTPException, status, Depends
import database

# 30 days session validity
SESSION_EXPIRY_DAYS = 30

def hash_password(password: str) -> str:
    """Hash password using PBKDF2 with SHA-256 and a 16-byte random salt."""
    salt = secrets.token_hex(16)
    db_hash = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt.encode('utf-8'), 100000)
    return f"{salt}:{db_hash.hex()}"

def verify_password(password: str, hashed_password: str) -> bool:
    """Verify password by rebuilding hash from salt and comparing in constant time."""
    try:
        salt, db_hash_hex = hashed_password.split(':')
        db_hash = bytes.fromhex(db_hash_hex)
        test_hash = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt.encode('utf-8'), 100000)
        return secrets.compare_digest(db_hash, test_hash)
    except Exception:
        return False

def start_user_session(user_id: int) -> str:
    """Generate session token, save to database, and return it."""
    token = secrets.token_urlsafe(32)
    expires_at = datetime.utcnow() + timedelta(days=SESSION_EXPIRY_DAYS)
    database.create_session(token, user_id, expires_at)
    return token

async def get_current_user(authorization: str = Header(None)):
    """FastAPI route dependency that extracts and validates the Bearer token."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or malformed Authorization header. Must be Bearer <token>.",
        )
    token = authorization.split(" ")[1]
    user = database.get_user_by_session_token(token)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has expired or token is invalid.",
        )
    return user
