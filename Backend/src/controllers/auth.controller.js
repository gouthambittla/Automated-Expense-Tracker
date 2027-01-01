import bcrypt from "bcrypt";
import { query } from "../config/db.js";
import { generateAccessToken } from "../utils/jwt.js";
import {
  issueRefreshToken,
  revokeRefreshToken,
  useRefreshToken,
} from "../services/refreshTokens.js";

export const register = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        message: "Name, email, and password are required",
      });
    }

    const existingUser = await query("SELECT id FROM users WHERE email = $1", [
      email,
    ]);

    if (existingUser.rows.length > 0) {
      return res.status(409).json({
        message: "User already exists with this email",
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const result = await query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, created_at`,
      [name, email, passwordHash],
    );

    const user = result.rows[0];

    const token = generateAccessToken({
      userId: user.id,
      email: user.email,
    });
    const refreshToken = await issueRefreshToken(user.id);

    return res.status(201).json({
      message: "User registered successfully",
      token,
      refreshToken,
      user,
    });
  } catch (error) {
    console.error("Register error:", error);
    return res.status(500).json({
      message: "Internal server error",
    });
  }
};

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: "Email and password are required",
      });
    }

    const result = await query(
      `SELECT id, name, email, password_hash
       FROM users
       WHERE email = $1`,
      [email],
    );

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({
        message: "Invalid credentials",
      });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password_hash);

    if (!isPasswordValid) {
      return res.status(401).json({
        message: "Invalid credentials",
      });
    }

    const token = generateAccessToken({
      userId: user.id,
      email: user.email,
    });
    const refreshToken = await issueRefreshToken(user.id);

    return res.status(200).json({
      message: "Login successful",
      token,
      refreshToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({
      message: "Internal server error",
    });
  }
};

const readRefreshToken = (req) => {
  const token = req.body?.refreshToken;
  return typeof token === "string" && token ? token : null;
};

/** 401 means the session is over and the user must log in again. */
export const refresh = async (req, res) => {
  try {
    const refreshToken = readRefreshToken(req);
    if (!refreshToken) {
      return res.status(400).json({ message: "refreshToken is required" });
    }

    const user = await useRefreshToken(refreshToken);
    if (!user) {
      return res
        .status(401)
        .json({ message: "Invalid or expired refresh token" });
    }

    const token = generateAccessToken({ userId: user.id, email: user.email });
    return res.status(200).json({ token });
  } catch (error) {
    console.error("Refresh error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/** Needs no access token, so a device can log out after its access token expired. */
export const logout = async (req, res) => {
  try {
    const refreshToken = readRefreshToken(req);
    if (!refreshToken) {
      return res.status(400).json({ message: "refreshToken is required" });
    }

    await revokeRefreshToken(refreshToken);
    return res.status(200).json({ message: "Logged out" });
  } catch (error) {
    console.error("Logout error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};
