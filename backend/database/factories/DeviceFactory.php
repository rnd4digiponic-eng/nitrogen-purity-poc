<?php
namespace Database\Factories;
use App\Domain\Fleet\Device;
use Illuminate\Database\Eloquent\Factories\Factory;
class DeviceFactory extends Factory {protected$model=Device::class;public function definition():array{return['hardware_id'=>strtolower(fake()->unique()->regexify('[0-9a-f]{12}')),'name'=>'Nitro Purity '.fake()->numerify('###'),'status'=>'active'];}}
