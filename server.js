
require('dotenv').config();

const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const pool = require('./db');
const authMiddleware = require('./authMiddleware');

const app = express();
const PORT = 3000;

const SECRET_KEY = process.env.JWT_SECRET;

if (!SECRET_KEY) {
    throw new Error('JWT_SECRET est manquant dans le fichier .env');
}

app.use(express.json());

// ==========================================
// ROUTE D'ACCUEIL
// ==========================================

app.get('/', (req, res) => {
    res.send('Welcome to Task Manager API');
});

// ==========================================
// INSCRIPTION
// ==========================================

app.post('/signup', async (req, res) => {
    const { username, password } = req.body ?? {};

    if (
        typeof username !== 'string' ||
        username.trim() === '' ||
        typeof password !== 'string' ||
        password.length < 6
    ) {
        return res.status(400).json({
            error: 'Un nom utilisateur est obligatoire et le mot de passe doit contenir au moins 6 caractères.'
        });
    }

    try {
        const passwordHash = await bcrypt.hash(password, 10);

        const [result] = await pool.query(
            'INSERT INTO users (username, password_hash) VALUES (?, ?)',
            [username.trim(), passwordHash]
        );

        return res.status(201).json({
            message: 'Utilisateur créé avec succès.',
            user: {
                id: result.insertId,
                username: username.trim()
            }
        });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                error: 'Ce nom utilisateur existe déjà.'
            });
        }

        console.error(error);

        return res.status(500).json({
            error: 'Erreur lors de la création du compte.'
        });
    }
});

// ==========================================
// CONNEXION
// ==========================================

app.post('/login', async (req, res) => {
    const { username, password } = req.body ?? {};

    if (
        typeof username !== 'string' ||
        typeof password !== 'string' ||
        !username.trim() ||
        !password
    ) {
        return res.status(400).json({
            error: 'Nom utilisateur et mot de passe obligatoires.'
        });
    }

    try {
        const [users] = await pool.query(
            'SELECT id, username, password_hash FROM users WHERE username = ?',
            [username.trim()]
        );

        if (users.length === 0) {
            return res.status(401).json({
                error: 'Identifiants incorrects.'
            });
        }

        const user = users[0];

        const passwordValid = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!passwordValid) {
            return res.status(401).json({
                error: 'Identifiants incorrects.'
            });
        }

        const token = jwt.sign(
            {
                userId: user.id,
                username: user.username
            },
            SECRET_KEY,
            {
                expiresIn: '1h'
            }
        );

        return res.status(200).json({
            message: 'Connexion réussie.',
            token: token
        });
    } catch (error) {
        console.error(error);

        return res.status(500).json({
            error: 'Erreur lors de la connexion.'
        });
    }
});

// ==========================================
// PROTECTION DES ROUTES TASKS
// ==========================================

// Toutes les routes /tasks nécessitent un token valide.
app.use('/tasks', authMiddleware);

// ==========================================
// CRÉER UNE TÂCHE
// ==========================================

app.post('/tasks', async (req, res) => {
    const { title, description } = req.body ?? {};

    if (typeof title !== 'string' || title.trim() === '') {
        return res.status(400).json({
            error: 'Le titre est obligatoire.'
        });
    }

    try {
        const [result] = await pool.query(
            `INSERT INTO tasks (title, description, user_id)
       VALUES (?, ?, ?)`,
            [
                title.trim(),
                description ?? null,
                req.user.id
            ]
        );

        return res.status(201).json({
            id: result.insertId,
            title: title.trim(),
            description: description ?? null,
            status: 'todo',
            user_id: req.user.id
        });
    } catch (error) {
        console.error(error);

        return res.status(500).json({
            error: 'Erreur lors de la création de la tâche.'
        });
    }
});

// ==========================================
// AFFICHER TOUTES LES TÂCHES DE L'UTILISATEUR
// ==========================================

app.get('/tasks', async (req, res) => {
    try {
        const [tasks] = await pool.query(
            'SELECT * FROM tasks WHERE user_id = ? ORDER BY id DESC',
            [req.user.id]
        );

        return res.status(200).json(tasks);
    } catch (error) {
        console.error(error);

        return res.status(500).json({
            error: 'Erreur lors de la récupération des tâches.'
        });
    }
});

// ==========================================
// AFFICHER UNE TÂCHE
// ==========================================

app.get('/tasks/:id', async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({
            error: 'Identifiant invalide.'
        });
    }

    try {
        const [tasks] = await pool.query(
            'SELECT * FROM tasks WHERE id = ? AND user_id = ?',
            [id, req.user.id]
        );

        if (tasks.length === 0) {
            return res.status(404).json({
                error: 'Tâche introuvable.'
            });
        }

        return res.status(200).json(tasks[0]);
    } catch (error) {
        console.error(error);

        return res.status(500).json({
            error: 'Erreur lors de la récupération de la tâche.'
        });
    }
});

// ==========================================
// MODIFIER UNE TÂCHE
// ==========================================

app.put('/tasks/:id', async (req, res) => {
    const id = Number(req.params.id);
    const { title, description, status } = req.body ?? {};

    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({
            error: 'Identifiant invalide.'
        });
    }

    if (typeof title !== 'string' || title.trim() === '') {
        return res.status(400).json({
            error: 'Le titre est obligatoire.'
        });
    }

    const allowedStatuses = ['todo', 'in_progress', 'done'];

    if (status !== undefined && !allowedStatuses.includes(status)) {
        return res.status(400).json({
            error: 'Statut invalide. Valeurs autorisées : todo, in_progress, done.'
        });
    }

    try {
        const [existingTasks] = await pool.query(
            'SELECT id FROM tasks WHERE id = ? AND user_id = ?',
            [id, req.user.id]
        );

        if (existingTasks.length === 0) {
            return res.status(404).json({
                error: 'Tâche introuvable.'
            });
        }

        await pool.query(
            `UPDATE tasks
       SET title = ?, description = ?, status = ?
       WHERE id = ? AND user_id = ?`,
            [
                title.trim(),
                description ?? null,
                status ?? 'todo',
                id,
                req.user.id
            ]
        );

        const [updatedTasks] = await pool.query(
            'SELECT * FROM tasks WHERE id = ? AND user_id = ?',
            [id, req.user.id]
        );

        return res.status(200).json(updatedTasks[0]);
    } catch (error) {
        console.error(error);

        return res.status(500).json({
            error: 'Erreur lors de la modification de la tâche.'
        });
    }
});

// ==========================================
// SUPPRIMER UNE TÂCHE
// ==========================================

app.delete('/tasks/:id', async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({
            error: 'Identifiant invalide.'
        });
    }

    try {
        const [result] = await pool.query(
            'DELETE FROM tasks WHERE id = ? AND user_id = ?',
            [id, req.user.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                error: 'Tâche introuvable.'
            });
        }

        return res.status(204).send();
    } catch (error) {
        console.error(error);

        return res.status(500).json({
            error: 'Erreur lors de la suppression de la tâche.'
        });
    }
});

// ==========================================
// DÉMARRAGE DU SERVEUR
// ==========================================

app.listen(PORT, () => {
    console.log(`Serveur démarré sur http://localhost:${PORT}`);
});
