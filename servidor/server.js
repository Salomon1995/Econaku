require("dotenv").config();

const express = require("express");
const cors = require("cors");
const cloudinary = require("cloudinary").v2;
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const multer = require("multer");

const subirArchivo = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

const app = express();

const origenesPermitidos = [
  "https://econaku.pages.dev",
  "https://econaku.sch-12goku.workers.dev",
  "http://localhost:8000",
  "http://localhost:5500",
];

app.use(
  cors({
    origin: origenesPermitidos,
    credentials: true,
  }),
);
app.set("trust proxy", 1);
const mysql = require("mysql2/promise");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const session = require("express-session");

const conexion = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  connectionLimit: 5,
  ssl: {
    ca: fs.readFileSync(path.join(__dirname, "certificados", "isrgrootx1.pem")),
    minVersion: "TLSv1.2",
  },
});

const pool = {
  query: async (...args) => {
    const [resultado] = await conexion.query(...args);
    return resultado;
  },
};

conexion.on("error", (error) => {
  console.error("Error del pool MySQL:", error.code, error.message);
});
const PUERTO = process.env.PORT || 3000;

app.use(express.json());

/*app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: true,
      sameSite: "none",
      maxAge: 1000 * 60 * 60 * 2,
    },
  }),
);*/

const esProduccion = process.env.NODE_ENV === "production";
console.log("NODE_ENV:", process.env.NODE_ENV);
console.log("Es producción:", esProduccion);

app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: esProduccion,
      sameSite: esProduccion ? "none" : "lax",
      maxAge: 1000 * 60 * 60 * 2,
    },
  }),
);

function soloAdministrador(req, res, next) {
  if (!req.session.usuario || req.session.usuario.rol !== "admin") {
    return res.status(403).json({
      error: "No tienes permisos para realizar esta operación",
    });
  }

  next();
}

app.post(
  "/api/admin/subir-imagen",
  soloAdministrador,
  subirArchivo.single("imagen"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No se recibió ninguna imagen" });
      }

      const resultado = await new Promise((resolve, reject) => {
        const flujo = cloudinary.uploader.upload_stream(
          { folder: "econaku/especies", resource_type: "image" },
          (error, resultado) => {
            if (error) reject(error);
            else resolve(resultado);
          },
        );

        flujo.end(req.file.buffer);
      });

      res.json({ secure_url: resultado.secure_url });
    } catch (error) {
      console.error("Error al subir imagen:", error);
      res.status(500).json({ error: "No se pudo subir la imagen" });
    }
  },
);

app.get("/api", (req, res) => {
  res.json({
    mensaje: "API de Misantla-Dex funcionando",
  });
});

app.get("/api/admin/prueba", soloAdministrador, (req, res) => {
  res.json({
    mensaje: "Acceso autorizado al administrador",
    usuario: req.session.usuario.nombre_usuario,
  });
});

app.get("/api/habitats", async (req, res) => {
  try {
    const [habitats] = await conexion.query("SELECT * FROM habitats");

    res.json(habitats);
  } catch (error) {
    console.error("Error al consultar hábitats:", error.message);
    res.status(500).json({
      error: "No se pudieron consultar los hábitats",
    });
  }
});

app.post("/api/habitats", soloAdministrador, async (req, res) => {
  const { codigo, nombre, descripcion, imagen_fondo } = req.body;

  if (!codigo?.trim() || !nombre?.trim()) {
    return res.status(400).json({
      error: "El código y el nombre son obligatorios",
    });
  }

  try {
    const resultado = await pool.query(
      `INSERT INTO habitats
                (codigo, nombre, descripcion, imagen_fondo)
             VALUES (?, ?, ?, ?)`,
      [
        codigo.trim().toLowerCase(),
        nombre.trim(),
        descripcion?.trim() || null,
        imagen_fondo?.trim() || null,
      ],
    );

    res.status(201).json({
      mensaje: "Hábitat registrado correctamente",
      id_habitat: resultado.insertId,
    });
  } catch (error) {
    console.error("Error al registrar hábitat:", error.message);

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        error: "Ese código de hábitat ya existe",
      });
    }

    res.status(500).json({
      error: "No se pudo registrar el hábitat",
    });
  }
});

app.put("/api/habitats/:id", soloAdministrador, async (req, res) => {
  const id = Number(req.params.id);
  const { codigo, nombre, descripcion, imagen_fondo } = req.body;

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      error: "El identificador no es válido",
    });
  }

  if (!codigo?.trim() || !nombre?.trim()) {
    return res.status(400).json({
      error: "El código y el nombre son obligatorios",
    });
  }

  try {
    const resultado = await pool.query(
      `UPDATE habitats
             SET codigo = ?,
                 nombre = ?,
                 descripcion = ?,
                 imagen_fondo = ?
             WHERE id_habitat = ?`,
      [
        codigo.trim().toLowerCase(),
        nombre.trim(),
        descripcion?.trim() || null,
        imagen_fondo?.trim() || null,
        id,
      ],
    );

    if (resultado.affectedRows === 0) {
      const existe = await pool.query(
        "SELECT id_habitat FROM habitats WHERE id_habitat = ?",
        [id],
      );

      if (existe.length === 0) {
        return res.status(404).json({
          error: "El hábitat no existe",
        });
      }
    }

    res.json({
      mensaje: "Hábitat actualizado correctamente",
    });
  } catch (error) {
    console.error("Error al modificar hábitat:", error.message);

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        error: "Ese código de hábitat ya está registrado",
      });
    }

    res.status(500).json({
      error: "No se pudo modificar el hábitat",
    });
  }
});

app.delete("/api/habitats/:id", soloAdministrador, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      error: "El identificador no es válido",
    });
  }

  try {
    const habitats = await pool.query(
      "SELECT id_habitat FROM habitats WHERE id_habitat = ?",
      [id],
    );

    if (habitats.length === 0) {
      return res.status(404).json({
        error: "El hábitat no existe",
      });
    }

    const relaciones = await pool.query(
      "SELECT id_especie FROM especie_habitat WHERE id_habitat = ? LIMIT 1",
      [id],
    );

    if (relaciones.length > 0) {
      return res.status(409).json({
        error:
          "No puedes eliminar este hábitat porque tiene especies asignadas",
      });
    }

    await pool.query("DELETE FROM habitats WHERE id_habitat = ?", [id]);

    res.json({
      mensaje: "Hábitat eliminado correctamente",
    });
  } catch (error) {
    console.error("Error al eliminar hábitat:", error.message);

    res.status(500).json({
      error: "No se pudo eliminar el hábitat",
    });
  }
});

app.get("/api/especies", async (req, res) => {
  try {
    const [especies] = await conexion.query(`
            SELECT
                e.id_especie,
                e.codigo,
                e.nombre,
                e.nombre_cientifico,
                e.categoria,
                e.descripcion,
                e.imagen_url,
                e.imagen_ilustracion,
                e.imagen_fotografia,
                e.morfologia,
                e.dato_curioso,
                e.conservacion,
                e.tipo_coleccion,
                e.rareza,
                eh.id_habitat,
                h.nombre AS habitat
            FROM especies e
            LEFT JOIN especie_habitat eh
                ON e.id_especie = eh.id_especie
            LEFT JOIN habitats h
                ON eh.id_habitat = h.id_habitat
            ORDER BY e.id_especie
        `);

    const especiesAgrupadas = [];

    for (const especie of especies) {
      let existente = especiesAgrupadas.find(
        (item) => item.id_especie === especie.id_especie,
      );

      if (!existente) {
        existente = {
          id_especie: especie.id_especie,
          codigo: especie.codigo,
          nombre: especie.nombre,
          nombre_cientifico: especie.nombre_cientifico,
          categoria: especie.categoria,
          descripcion: especie.descripcion,
          imagen_url: especie.imagen_url,
          imagen_ilustracion: especie.imagen_ilustracion,
          imagen_fotografia: especie.imagen_fotografia,
          morfologia: especie.morfologia,
          dato_curioso: especie.dato_curioso,
          conservacion: especie.conservacion,
          tipo_coleccion: especie.tipo_coleccion,
          rareza: especie.rareza,
          habitats: [],
        };

        especiesAgrupadas.push(existente);
      }

      if (especie.id_habitat !== null && especie.id_habitat !== undefined) {
        existente.habitats.push({
          id_habitat: especie.id_habitat,
          nombre: especie.habitat,
        });
      }
    }

    res.json(especiesAgrupadas);
  } catch (error) {
    console.error("Error al consultar especies:", error);

    res.status(500).json({
      error: "No se pudieron consultar las especies",
    });
  }
});

app.post("/api/especies", soloAdministrador, async (req, res) => {
  const {
    codigo,
    nombre,
    nombre_cientifico,
    categoria,
    tipo_coleccion,
    rareza,
    descripcion,
    morfologia,
    dato_curioso,
    conservacion,
    imagen_ilustracion,
    imagen_fotografia,
    habitatIds,
  } = req.body;

  const categoriasValidas = ["flora", "fauna", "hongos"];
  const rarezasValidas = ["comun", "poco_comun", "rara", "muy_rara"];
  const tiposColeccionValidos = ["normal", "invasora", "fosil"];

  if (!codigo?.trim() || !nombre?.trim()) {
    return res.status(400).json({
      error: "El código y el nombre son obligatorios",
    });
  }

  if (!categoriasValidas.includes(categoria)) {
    return res.status(400).json({
      error: "La categoría no es válida",
    });
  }

  if (!tiposColeccionValidos.includes(tipo_coleccion || "normal")) {
    return res.status(400).json({
      error: "El tipo de colección no es válido",
    });
  }

  if (!rarezasValidas.includes(rareza)) {
    return res.status(400).json({
      error: "La rareza no es válida",
    });
  }

  if (
    !Array.isArray(habitatIds) ||
    habitatIds.length === 0 ||
    !habitatIds.every((id) => Number.isInteger(id) && id > 0)
  ) {
    return res.status(400).json({
      error: "Debes seleccionar al menos un hábitat válido",
    });
  }

  const habitatsUnicos = [...new Set(habitatIds)];

  if (habitatsUnicos.length !== habitatIds.length) {
    return res.status(400).json({
      error: "No puedes repetir hábitats",
    });
  }

  let conexionDB;

  try {
    conexionDB = await conexion.getConnection();
    await conexionDB.beginTransaction();

    const [habitats] = await conexionDB.query(
      `SELECT id_habitat
             FROM habitats
             WHERE id_habitat IN (${habitatsUnicos.map(() => "?").join(",")})`,
      habitatsUnicos,
    );

    if (habitats.length !== habitatsUnicos.length) {
      await conexionDB.rollback();

      return res.status(400).json({
        error: "Uno o varios hábitats no existen",
      });
    }

    const [resultado] = await conexionDB.query(
      `INSERT INTO especies
        (codigo, nombre, nombre_cientifico, categoria,
         tipo_coleccion, descripcion, morfologia, dato_curioso,
         conservacion, rareza, imagen_url,
         imagen_ilustracion, imagen_fotografia)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        codigo.trim(),
        nombre.trim(),
        nombre_cientifico?.trim() || null,
        categoria,
        tipo_coleccion || "normal",
        descripcion?.trim() || null,
        morfologia?.trim() || null,
        dato_curioso?.trim() || null,
        conservacion?.trim() || null,
        rareza,
        req.body.imagen_url?.trim() || null,
        imagen_ilustracion?.trim() || null,
        imagen_fotografia?.trim() || null,
      ],
    );

    const idEspecie = resultado.insertId;

    for (const idHabitat of habitatsUnicos) {
      await conexionDB.query(
        `INSERT INTO especie_habitat
                    (id_especie, id_habitat)
                 VALUES (?, ?)`,
        [idEspecie, idHabitat],
      );
    }

    await conexionDB.commit();

    res.status(201).json({
      mensaje: "Especie registrada correctamente",
      id_especie: idEspecie,
    });
  } catch (error) {
    if (conexionDB) {
      await conexionDB.rollback();
    }

    console.error("Error al registrar especie:", error.message);

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        error: "El código de la especie ya existe",
      });
    }

    res.status(500).json({
      error: "No se pudo registrar la especie",
    });
  } finally {
    if (conexionDB) {
      conexionDB.release();
    }
  }
});

app.put("/api/especies/:id", soloAdministrador, async (req, res) => {
  const idEspecie = Number(req.params.id);

  const {
    codigo,
    nombre,
    nombre_cientifico,
    categoria,
    tipo_coleccion,
    rareza,
    descripcion,
    morfologia,
    dato_curioso,
    conservacion,
    imagen_ilustracion,
    imagen_fotografia,
    habitatIds,
  } = req.body;

  const categoriasValidas = ["flora", "fauna", "hongos"];
  const rarezasValidas = ["comun", "poco_comun", "rara", "muy_rara"];
  const tiposColeccionValidos = ["normal", "invasora", "fosil"];

  if (!Number.isInteger(idEspecie) || idEspecie <= 0) {
    return res.status(400).json({
      error: "El identificador de la especie no es válido",
    });
  }

  if (!codigo?.trim() || !nombre?.trim()) {
    return res.status(400).json({
      error: "El código y el nombre son obligatorios",
    });
  }

  if (!categoriasValidas.includes(categoria)) {
    return res.status(400).json({
      error: "La categoría no es válida",
    });
  }

  if (!tiposColeccionValidos.includes(tipo_coleccion || "normal")) {
    return res.status(400).json({
      error: "El tipo de colección no es válido",
    });
  }

  if (!rarezasValidas.includes(rareza)) {
    return res.status(400).json({
      error: "La rareza no es válida",
    });
  }

  if (
    !Array.isArray(habitatIds) ||
    habitatIds.length === 0 ||
    !habitatIds.every((id) => Number.isInteger(id) && id > 0)
  ) {
    return res.status(400).json({
      error: "Debes seleccionar al menos un hábitat válido",
    });
  }

  const habitatsUnicos = [...new Set(habitatIds)];

  if (habitatsUnicos.length !== habitatIds.length) {
    return res.status(400).json({
      error: "No puedes repetir hábitats",
    });
  }

  let conexionDB;

  try {
    conexionDB = await conexion.getConnection();
    await conexionDB.beginTransaction();

    const [especies] = await conexionDB.query(
      "SELECT id_especie FROM especies WHERE id_especie = ?",
      [idEspecie],
    );

    if (especies.length === 0) {
      await conexionDB.rollback();

      return res.status(404).json({
        error: "La especie no existe",
      });
    }

    const [habitats] = await conexionDB.query(
      `SELECT id_habitat
             FROM habitats
             WHERE id_habitat IN (${habitatsUnicos.map(() => "?").join(",")})`,
      habitatsUnicos,
    );

    if (habitats.length !== habitatsUnicos.length) {
      await conexionDB.rollback();

      return res.status(400).json({
        error: "Uno o varios hábitats no existen",
      });
    }

    await conexionDB.query(
      `UPDATE especies
         SET codigo = ?,
             nombre = ?,
             nombre_cientifico = ?,
             categoria = ?,
             tipo_coleccion = ?,
             descripcion = ?,
             morfologia = ?,
             dato_curioso = ?,
             conservacion = ?,
             rareza = ?,
             imagen_url = ?,
             imagen_ilustracion = ?,
             imagen_fotografia = ?
         WHERE id_especie = ?`,
      [
        codigo.trim(),
        nombre.trim(),
        nombre_cientifico?.trim() || null,
        categoria,
        tipo_coleccion || "normal",
        descripcion?.trim() || null,
        morfologia?.trim() || null,
        dato_curioso?.trim() || null,
        conservacion?.trim() || null,
        rareza,
        req.body.imagen_url?.trim() || null,
        imagen_ilustracion?.trim() || null,
        imagen_fotografia?.trim() || null,
        idEspecie,
      ],
    );

    await conexionDB.query("DELETE FROM especie_habitat WHERE id_especie = ?", [
      idEspecie,
    ]);

    for (const idHabitat of habitatsUnicos) {
      await conexionDB.query(
        `INSERT INTO especie_habitat
                    (id_especie, id_habitat)
                 VALUES (?, ?)`,
        [idEspecie, idHabitat],
      );
    }

    await conexionDB.commit();

    res.json({
      mensaje: "Especie actualizada correctamente",
      id_especie: idEspecie,
    });
  } catch (error) {
    if (conexionDB) {
      await conexionDB.rollback();
    }

    console.error("Error al actualizar especie:", error.message);

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        error: "El código de la especie ya existe",
      });
    }

    res.status(500).json({
      error: "No se pudo actualizar la especie",
    });
  } finally {
    if (conexionDB) {
      conexionDB.release();
    }
  }
});

app.delete("/api/especies/:id", soloAdministrador, async (req, res) => {
  const idEspecie = Number(req.params.id);

  if (!Number.isInteger(idEspecie) || idEspecie <= 0) {
    return res.status(400).json({
      error: "El identificador de la especie no es válido",
    });
  }

  let conexionDB;

  try {
    conexionDB = await conexion.getConnection();
    await conexionDB.beginTransaction();

    const [especies] = await conexionDB.query(
      "SELECT id_especie FROM especies WHERE id_especie = ?",
      [idEspecie],
    );

    if (especies.length === 0) {
      await conexionDB.rollback();

      return res.status(404).json({
        error: "La especie no existe",
      });
    }

    await conexionDB.query("DELETE FROM descubrimientos WHERE id_especie = ?", [
      idEspecie,
    ]);

    await conexionDB.query("DELETE FROM especie_habitat WHERE id_especie = ?", [
      idEspecie,
    ]);

    await conexionDB.query("DELETE FROM especies WHERE id_especie = ?", [
      idEspecie,
    ]);

    await conexionDB.commit();

    res.json({
      mensaje: "Especie eliminada correctamente",
      id_especie: idEspecie,
    });
  } catch (error) {
    if (conexionDB) {
      await conexionDB.rollback();
    }

    console.error("Error al eliminar especie:", error.message);

    res.status(500).json({
      error: "No se pudo eliminar la especie",
    });
  } finally {
    if (conexionDB) {
      conexionDB.release();
    }
  }
});

app.post("/api/registro", async (req, res) => {
  const { nombre_usuario, password } = req.body;

  if (!nombre_usuario || !password) {
    return res.status(400).json({
      error: "El usuario y la contraseña son obligatorios",
    });
  }

  if (nombre_usuario.trim().length < 3 || password.length < 8) {
    return res.status(400).json({
      error: "El usuario debe tener al menos 3 caracteres y la contraseña 8",
    });
  }

  try {
    const hash = await bcrypt.hash(password, 12);

    await pool.query(
      "INSERT INTO usuarios (nombre_usuario, password_hash) VALUES (?, ?)",
      [nombre_usuario.trim(), hash],
    );

    res.status(201).json({
      mensaje: "Usuario registrado correctamente",
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        error: "Ese nombre de usuario ya existe",
      });
    }

    console.error("Error al registrar usuario:", error.message);

    res.status(500).json({
      error: "No se pudo registrar el usuario",
    });
  }
});

app.post("/api/admin/usuarios", soloAdministrador, async (req, res) => {
  const { nombre_usuario, password } = req.body;

  if (!nombre_usuario || !password) {
    return res.status(400).json({
      error: "El usuario y la contraseña son obligatorios",
    });
  }

  if (nombre_usuario.trim().length < 3 || password.length < 8) {
    return res.status(400).json({
      error: "El usuario debe tener al menos 3 caracteres y la contraseña 8",
    });
  }

  try {
    const hash = await bcrypt.hash(password, 12);

    await pool.query(
      `INSERT INTO usuarios
                (nombre_usuario, password_hash, rol)
             VALUES (?, ?, 'admin')`,
      [nombre_usuario.trim(), hash],
    );

    res.status(201).json({
      mensaje: "Administrador creado correctamente",
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        error: "Ese nombre de usuario ya existe",
      });
    }

    console.error("Error al crear administrador:", error.message);

    res.status(500).json({
      error: "No se pudo crear el administrador",
    });
  }
});

app.get("/api/admin/usuarios", soloAdministrador, async (req, res) => {
  try {
    const administradores = await pool.query(
      `SELECT id_usuario, nombre_usuario, rol
             FROM usuarios
             WHERE rol = 'admin'
             ORDER BY id_usuario`,
    );

    res.json(administradores);
  } catch (error) {
    console.error("Error al consultar administradores:", error.message);

    res.status(500).json({
      error: "No se pudieron consultar los administradores",
    });
  }
});

app.put(
  "/api/admin/usuarios/:id/password",
  soloAdministrador,
  async (req, res) => {
    const id = Number(req.params.id);
    const { password } = req.body;

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        error: "El identificador no es válido",
      });
    }

    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({
        error: "La contraseña debe tener al menos 8 caracteres",
      });
    }

    try {
      const hash = await bcrypt.hash(password, 12);

      const resultado = await pool.query(
        `UPDATE usuarios
             SET password_hash = ?
             WHERE id_usuario = ? AND rol = 'admin'`,
        [hash, id],
      );

      if (resultado.affectedRows === 0) {
        return res.status(404).json({
          error: "El administrador no existe",
        });
      }

      res.json({
        mensaje: "Contraseña actualizada correctamente",
      });
    } catch (error) {
      console.error("Error al modificar contraseña:", error.message);

      res.status(500).json({
        error: "No se pudo modificar la contraseña",
      });
    }
  },
);

app.post("/api/login", async (req, res) => {
  const { nombre_usuario, password } = req.body;

  if (!nombre_usuario || !password) {
    return res.status(400).json({
      error: "El usuario y la contraseña son obligatorios",
    });
  }

  try {
    const usuarios = await pool.query(
      "SELECT id_usuario, nombre_usuario, password_hash, rol FROM usuarios WHERE nombre_usuario = ? LIMIT 1",
      [nombre_usuario.trim()],
    );

    if (usuarios.length === 0) {
      return res.status(401).json({
        error: "Usuario o contraseña incorrectos",
      });
    }

    const usuario = usuarios[0];
    const coincide = await bcrypt.compare(password, usuario.password_hash);

    if (!coincide) {
      return res.status(401).json({
        error: "Usuario o contraseña incorrectos",
      });
    }

    req.session.regenerate((error) => {
      if (error) {
        console.error("Error al regenerar sesión:", error);

        return res.status(500).json({
          error: "No se pudo iniciar la sesión",
        });
      }

      req.session.usuario = {
        id_usuario: usuario.id_usuario,
        nombre_usuario: usuario.nombre_usuario,
        rol: usuario.rol,
      };

      req.session.save((error) => {
        if (error) {
          console.error("Error al guardar sesión:", error);

          return res.status(500).json({
            error: "No se pudo guardar la sesión",
          });
        }

        console.log("Sesión guardada correctamente:", req.sessionID);

        return res.json({
          mensaje: "Inicio de sesión correcto",
          usuario: req.session.usuario,
        });
      });
    });
  } catch (error) {
    console.error("Error al iniciar sesión:", error.message);

    return res.status(500).json({
      error: "No se pudo iniciar sesión",
    });
  }
});

app.get("/api/sesion", (req, res) => {
  console.log("Cookie recibida:", req.headers.cookie);
  console.log("ID de sesión:", req.sessionID);
  console.log("Usuario en sesión:", req.session.usuario);
  if (!req.session.usuario) {
    return res.status(401).json({
      error: "No hay una sesión iniciada",
    });
  }

  res.json({
    mensaje: "Sesión activa",
    usuario: req.session.usuario,
  });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      return res.status(500).json({
        error: "No se pudo cerrar la sesión",
      });
    }

    res.clearCookie("connect.sid", {
      httpOnly: true,
      secure: true,
      sameSite: "none",
    });

    res.json({
      mensaje: "Sesión cerrada correctamente",
    });
  });
});


app.post("/api/descubrimientos", async (req, res) => {
  if (!req.session.usuario) {
    return res.status(401).json({
      error: "Debes iniciar sesión",
    });
  }

  const { id_especie } = req.body;

  if (!Number.isInteger(id_especie) || id_especie <= 0) {
    return res.status(400).json({
      error: "El identificador de la especie no es válido",
    });
  }

  let conexionUsuario;

  try {
    const idUsuario = req.session.usuario.id_usuario;

    conexionUsuario = await conexion.getConnection();
    await conexionUsuario.beginTransaction();

    // Comprobar que la especie exista.
    const [especies] = await conexionUsuario.query(
      `SELECT id_especie
       FROM especies
       WHERE id_especie = ?`,
      [id_especie]
    );

    if (especies.length === 0) {
      await conexionUsuario.rollback();

      return res.status(404).json({
        error: "La especie no existe",
      });
    }

    // Registrar el descubrimiento sin permitir duplicados.
    const [resultado] = await conexionUsuario.query(
      `INSERT IGNORE INTO descubrimientos
       (id_usuario, id_especie)
       VALUES (?, ?)`,
      [idUsuario, id_especie]
    );

    // Si ya estaba descubierta, no otorgar otro fragmento.
    if (resultado.affectedRows === 0) {
      await conexionUsuario.rollback();

      return res.json({
        mensaje: "La especie ya estaba descubierta",
        nuevo_descubrimiento: false,
        fragmento_obtenido: false,
      });
    }

    // Otorgar un fragmento por el nuevo descubrimiento.
    await conexionUsuario.query(
      `INSERT INTO fragmentos_usuario
       (id_usuario, cantidad_fragmentos)
       VALUES (?, 1)
       ON DUPLICATE KEY UPDATE
       cantidad_fragmentos = LEAST(cantidad_fragmentos + 1, 6)`,
      [idUsuario]
    );

    // Consultar el progreso actualizado.
    const [progreso] = await conexionUsuario.query(
      `SELECT cantidad_fragmentos
       FROM fragmentos_usuario
       WHERE id_usuario = ?`,
      [idUsuario]
    );

    const fragmentos = progreso[0].cantidad_fragmentos;

    await conexionUsuario.commit();

    return res.status(201).json({
      mensaje: "Especie descubierta y fragmento registrado",
      nuevo_descubrimiento: true,
      fragmento_obtenido: true,
      cantidad_fragmentos: fragmentos,
      rompecabezas_desbloqueado: fragmentos >= 6,
    });

  } catch (error) {
    if (conexionUsuario) {
      await conexionUsuario.rollback();
    }

    console.error("Error al guardar descubrimiento:", error);

    return res.status(500).json({
      error: "No se pudo guardar el descubrimiento",
    });

  } finally {
    if (conexionUsuario) {
      conexionUsuario.release();
    }
  }
});


app.get("/api/descubrimientos", async (req, res) => {
  if (!req.session.usuario) {
    return res.status(401).json({
      error: "Debes iniciar sesión",
    });
  }

  try {
    const descubrimientos = await pool.query(
      `SELECT id_especie, fecha_descubrimiento
             FROM descubrimientos
             WHERE id_usuario = ?
             ORDER BY fecha_descubrimiento DESC`,
      [req.session.usuario.id_usuario],
    );

    res.json(descubrimientos);
  } catch (error) {
    console.error("Error al consultar descubrimientos:", error.message);

    res.status(500).json({
      error: "No se pudieron consultar los descubrimientos",
    });
  }
});

// CONSULTAR PROGRESO DE FRAGMENTOS DEL USUARIO
app.get("/api/fragmentos", async (req, res) => {
  if (!req.session.usuario) {
    return res.status(401).json({
      error: "Debes iniciar sesión",
    });
  }

  try {
    const idUsuario = req.session.usuario.id_usuario;

    const resultado = await pool.query(
      `SELECT cantidad_fragmentos
       FROM fragmentos_usuario
       WHERE id_usuario = ?`,
      [idUsuario],
    );

    const fragmentos =
      resultado.length > 0 ? resultado[0].cantidad_fragmentos : 0;

    res.json({
      cantidad_fragmentos: fragmentos,
      rompecabezas_desbloqueado: fragmentos >= 6,
    });
  } catch (error) {
    console.error("Error al consultar fragmentos:", error.message);

    res.status(500).json({
      error: "No se pudo consultar el progreso de fragmentos",
    });
  }
});

// REGISTRAR UN FRAGMENTO DE FÓSIL
app.post("/api/fragmentos", async (req, res) => {
  if (!req.session.usuario) {
    return res.status(401).json({
      error: "Debes iniciar sesión",
    });
  }

  try {
    const idUsuario = req.session.usuario.id_usuario;

    // Probabilidad original: 12.5%
    const encontroFragmento = Math.random() < 0.125;

    if (encontroFragmento) {
      await pool.query(
        `INSERT INTO fragmentos_usuario
          (id_usuario, cantidad_fragmentos)
         VALUES (?, 1)
         ON DUPLICATE KEY UPDATE
          cantidad_fragmentos = LEAST(cantidad_fragmentos + 1, 6)`,
        [idUsuario],
      );
    }

    const resultado = await pool.query(
      `SELECT cantidad_fragmentos
       FROM fragmentos_usuario
       WHERE id_usuario = ?`,
      [idUsuario],
    );

    const fragmentos = resultado.length > 0
      ? resultado[0].cantidad_fragmentos
      : 0;

    res.json({
      fragmento_obtenido: encontroFragmento && fragmentos > 0,
      cantidad_fragmentos: fragmentos,
      rompecabezas_desbloqueado: fragmentos >= 6,
    });

  } catch (error) {
    console.error("Error al explorar fragmentos:", error.message);

    res.status(500).json({
      error: "No se pudo procesar la exploración",
    });
  }
});


app.get("/api/progreso-fosiles", async (req, res) => {
  if (!req.session.usuario) {
    return res.status(401).json({
      error: "Debes iniciar sesión",
    });
  }

  try {
    const idUsuario = req.session.usuario.id_usuario;

    const resultado = await pool.query(
      `SELECT cantidad_fragmentos
       FROM fragmentos_usuario
       WHERE id_usuario = ?`,
      [idUsuario]
    );

    const fragmentos = resultado.length > 0
      ? resultado[0].cantidad_fragmentos
      : 0;

    res.json({
      fragmentos,
      cantidad_fragmentos: fragmentos,
      rompecabezas_desbloqueado: fragmentos >= 6,
    });

  } catch (error) {
    console.error("Error al consultar progreso:", error);

    res.status(500).json({
      error: "No se pudo consultar el progreso",
    });
  }
});

// =====================================================
// RESTAURAR FÓSIL: CONSUME 6 FRAGMENTOS Y REGISTRA
// EL DESCUBRIMIENTO EN UNA SOLA TRANSACCIÓN.
// =====================================================


app.post("/api/restaurar-fosil", async (req, res) => {
  if (!req.session.usuario) {
    return res.status(401).json({
      error: "Debes iniciar sesión para restaurar fósiles.",
    });
  }

  const idUsuario = req.session.usuario.id_usuario;
  const idEspecie = Number(req.body.id_especie);

  if (!Number.isInteger(idEspecie) || idEspecie <= 0) {
    return res.status(400).json({
      error: "El identificador del fósil no es válido.",
    });
  }

  let conexionDB;

  try {
    conexionDB = await conexion.getConnection();
    await conexionDB.beginTransaction();

    // 1. Comprobar que exista y sea un fósil.
    const [especies] = await conexionDB.execute(
      `SELECT id_especie, nombre
       FROM especies
       WHERE id_especie = ?
       AND tipo_coleccion = 'fosil'
       FOR UPDATE`,
      [idEspecie]
    );

    if (especies.length === 0) {
      await conexionDB.rollback();

      return res.status(404).json({
        error: "El fósil solicitado no existe.",
      });
    }

    // 2. Consultar y bloquear los fragmentos del usuario.
    const [progreso] = await conexionDB.execute(
      `SELECT cantidad_fragmentos
       FROM fragmentos_usuario
       WHERE id_usuario = ?
       FOR UPDATE`,
      [idUsuario]
    );

    const fragmentos = progreso.length > 0
      ? Number(progreso[0].cantidad_fragmentos)
      : 0;

    if (fragmentos < 6) {
      await conexionDB.rollback();

      return res.status(400).json({
        error: "Necesitas 6 fragmentos para restaurar este fósil.",
        fragmentos_disponibles: fragmentos,
        fragmentos_necesarios: 6,
      });
    }

    // 3. Comprobar que el fósil no esté restaurado.
    const [descubrimientos] = await conexionDB.execute(
      `SELECT id_especie
       FROM descubrimientos
       WHERE id_usuario = ?
       AND id_especie = ?
       FOR UPDATE`,
      [idUsuario, idEspecie]
    );

    if (descubrimientos.length > 0) {
      await conexionDB.rollback();

      return res.status(409).json({
        error: "Este fósil ya fue restaurado.",
        ya_descubierto: true,
        fragmentos_disponibles: fragmentos,
      });
    }

    // 4. Descontar los seis fragmentos.
    const [descuento] = await conexionDB.execute(
      `UPDATE fragmentos_usuario
       SET cantidad_fragmentos = cantidad_fragmentos - 6
       WHERE id_usuario = ?
       AND cantidad_fragmentos >= 6`,
      [idUsuario]
    );

    if (descuento.affectedRows !== 1) {
      await conexionDB.rollback();

      return res.status(400).json({
        error: "No tienes suficientes fragmentos.",
      });
    }

    // 5. Registrar el fósil como descubierto.
    await conexionDB.execute(
      `INSERT INTO descubrimientos
       (id_usuario, id_especie)
       VALUES (?, ?)`,
      [idUsuario, idEspecie]
    );

    // 6. Consultar el saldo restante.
    const [saldo] = await conexionDB.execute(
      `SELECT cantidad_fragmentos
       FROM fragmentos_usuario
       WHERE id_usuario = ?`,
      [idUsuario]
    );

    const fragmentosRestantes = Number(
      saldo[0].cantidad_fragmentos
    );

    await conexionDB.commit();

    return res.json({
      mensaje: "¡Fósil restaurado correctamente!",
      nuevo_descubrimiento: true,
      id_especie: idEspecie,
      nombre: especies[0].nombre,
      fragmentos_disponibles: fragmentosRestantes,
    });

  } catch (error) {
    if (conexionDB) {
      await conexionDB.rollback();
    }

    console.error("Error al restaurar fósil:", error);

    return res.status(500).json({
      error: "No se pudo restaurar el fósil.",
    });

  } finally {
    if (conexionDB) {
      conexionDB.release();
    }
  }
});


app.listen(PUERTO, () => {
  console.log(`Servidor iniciado en http://localhost:${PUERTO}`);
});