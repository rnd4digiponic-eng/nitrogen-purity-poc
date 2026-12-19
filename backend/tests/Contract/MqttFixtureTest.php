<?php
namespace Tests\Contract;
use App\Domain\Messaging\MqttPayloadValidator;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;
class MqttFixtureTest extends TestCase
{
    #[Test]
    public function every_valid_fixture_has_message_id_name_and_data(): void
    {
        $files=glob(dirname(__DIR__,3).'/contracts/mqtt/fixtures/valid/*.json');
        $this->assertNotEmpty($files);
        foreach($files as$file){
            $x=json_decode(file_get_contents($file),true,64,JSON_THROW_ON_ERROR);
            $this->assertArrayHasKey('message_id',$x,$file);
            $this->assertArrayHasKey('name',$x,$file);
            $this->assertArrayHasKey('data',$x,$file);
        }
    }

    #[Test]
    public function worker_validator_accepts_all_known_response_and_event_fixtures(): void
    {
        $validator=$this->app->make(MqttPayloadValidator::class);
        $files=glob(dirname(__DIR__,3).'/contracts/mqtt/fixtures/valid/{response,event}.*.json',GLOB_BRACE);
        $this->assertNotEmpty($files);
        foreach($files as$file){
            $raw=file_get_contents($file);
            $payload=json_decode($raw,true,64,JSON_THROW_ON_ERROR);
            $kind=str_starts_with(basename($file),'response.')?'response':'event';
            $validator->assertValid($kind,$payload['name'],$raw);
            $this->addToAssertionCount(1);
        }
    }
}
