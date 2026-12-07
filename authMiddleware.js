
const jwt = require('jsonwebtoken');

const SECRET_KEY = process.env.JWT_SECRET;

function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            error: 'Token manquant. Veuillez vous connecter.'
        });
    }

    const token = authHeader.split(' ')[1];

    try {
        const payload = jwt.verify(token, SECRET_KEY);

        req.user = {
            id: payload.userId,
            username: payload.username
        };

        next();
    } catch (error) {
        return res.status(401).json({
            error: 'Token invalide ou expiré.'
        });
    }
}

module.exports = authMiddleware;
