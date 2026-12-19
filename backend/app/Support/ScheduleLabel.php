<?php

namespace App\Support;

final class ScheduleLabel
{
    public static function describe(string $rule): string
    {
        if (! preg_match('/^(\d{1,2}) (\d{1,2}) \* \* ([0-6]|\*)$/', trim($rule), $parts)
            || (int) $parts[1] > 59 || (int) $parts[2] > 23) return 'Jadwal khusus';
        $day = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
        return ($parts[3] === '*' ? 'Setiap hari' : 'Setiap '.$day[(int) $parts[3]])
            .' pukul '.sprintf('%02d:%02d', $parts[2], $parts[1]);
    }
}
