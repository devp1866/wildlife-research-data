"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getSpecies = void 0;
const supabase_1 = require("../db/supabase");
const getSpecies = async (req, res, next) => {
    try {
        const { data, error } = await supabase_1.supabase.from('species').select('*').order('common_name');
        if (error)
            throw error;
        res.json({ data });
    }
    catch (error) {
        next(error);
    }
};
exports.getSpecies = getSpecies;
